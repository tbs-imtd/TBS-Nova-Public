#!/usr/bin/env node
const { randomUUID } = require('crypto');
const {
  assertNovaConfig,
  deleteAgentIfPresent,
  parseArgs,
  registerAndLogin,
  requestJson,
  startAgentChat,
  waitForFinalEvent,
  walk,
} = require('./smoke-agent-helpers');

function textIncludes(value, expected) {
  if (typeof value === 'string') {
    return value.includes(expected);
  }
  if (value == null) {
    return false;
  }
  return JSON.stringify(value).includes(expected);
}

function findSubagentEvidence(messages, { childAgentId, childMarker }) {
  let childMarkerFound = false;
  let childReferenceFound = false;
  let subagentToolCallFound = false;

  walk(messages, (entry) => {
    const toolCall = entry.tool_call;
    const name = entry.name ?? entry.function?.name ?? toolCall?.name;
    const functionName = toolCall?.function?.name;
    if (name === 'subagent' || functionName === 'subagent') {
      subagentToolCallFound = true;
      if (textIncludes(toolCall?.subagent_content, childMarker)) {
        childMarkerFound = true;
      }
    }

    if (
      entry.subagentAgentId === childAgentId ||
      entry.subagent_agent_id === childAgentId ||
      entry.agent_id === childAgentId
    ) {
      childReferenceFound = true;
    }

    if (textIncludes(entry, childMarker)) {
      childMarkerFound = true;
    }
  });

  return { childMarkerFound, childReferenceFound, subagentToolCallFound };
}

async function deleteQaUser({ baseUrl, token, timeoutMs, email }) {
  try {
    await requestJson(baseUrl, '/api/user/delete', {
      body: {},
      method: 'DELETE',
      timeoutMs,
      token,
    });
  } catch (error) {
    console.error(`Cleanup failed for ${email}: ${error.message}`);
  }
}

async function run() {
  const options = parseArgs(process.argv);
  const runId = Date.now().toString();
  const email = `nova.subagent.qa+${runId}@example.com`;
  const password = `NovaSubagent${runId}!`;
  const marker = `NOVA_SUBAGENT_OK_${runId}`;
  const analystMarker = `NOVA_ANALYST_OK_${runId}`;
  let token;
  let childAgentId;
  let parentAgentId;

  try {
    token = await registerAndLogin({
      baseUrl: options.baseUrl,
      email,
      name: 'Nova Subagent QA',
      password,
      timeoutMs: options.timeoutMs,
    });

    const config = await assertNovaConfig(options.baseUrl, token, options.timeoutMs);
    const child = await requestJson(options.baseUrl, '/api/agents', {
      body: {
        dataClassification: 'unclassified',
        description: 'Analyzes a focused QA handoff and returns the requested marker',
        instructions: `You are an isolated analyst. For any assigned QA handoff, answer with exactly "${analystMarker}" and no other text.`,
        model: 'gpt-5.4',
        model_parameters: {},
        name: `Nova Analyst Subagent Smoke ${runId}`,
        provider: 'azureOpenAI',
        tools: [],
      },
      method: 'POST',
      timeoutMs: options.timeoutMs,
      token,
    });
    childAgentId = child.id;

    const parent = await requestJson(options.baseUrl, '/api/agents', {
      body: {
        dataClassification: 'unclassified',
        description: 'Disposable supervisor agent for live subagent execution smoke',
        instructions: `You are a supervisor. You must use the subagent tool exactly once for QA handoff analysis, then reply exactly "${marker}: ${analystMarker}" and no other text.`,
        model: 'gpt-5.4',
        model_parameters: {},
        name: `Nova Supervisor Subagent Smoke ${runId}`,
        provider: 'azureOpenAI',
        subagents: {
          agent_ids: [childAgentId],
          allowSelf: false,
          enabled: true,
        },
        tools: [],
      },
      method: 'POST',
      timeoutMs: options.timeoutMs,
      token,
    });
    parentAgentId = parent.id;

    const chat = await startAgentChat({
      agentId: parentAgentId,
      baseUrl: options.baseUrl,
      messageId: randomUUID(),
      text: `Use the subagent tool for a focused QA handoff. Ask the analyst to return "${analystMarker}". After the subagent completes, reply exactly "${marker}: ${analystMarker}".`,
      timeoutMs: options.timeoutMs,
      token,
    });

    const finalEvent = await waitForFinalEvent(
      options.baseUrl,
      token,
      chat.streamId,
      options.timeoutMs,
    );
    const responseText = JSON.stringify(finalEvent.responseMessage ?? {});
    if (!responseText.includes(marker) || !responseText.includes(analystMarker)) {
      throw new Error(
        `Final response did not include the expected parent and child markers for conversation ${chat.conversationId}: ${responseText.slice(
          0,
          2000,
        )}`,
      );
    }

    const messages = await requestJson(
      options.baseUrl,
      `/api/messages/${encodeURIComponent(chat.conversationId)}`,
      { token, timeoutMs: options.timeoutMs },
    );
    const evidence = findSubagentEvidence(messages, { childAgentId, childMarker: analystMarker });
    if (!evidence.subagentToolCallFound || !evidence.childMarkerFound) {
      throw new Error(`Persisted messages lacked subagent evidence: ${JSON.stringify(evidence)}`);
    }

    console.log(
      JSON.stringify(
        {
          appTitle: config.appTitle,
          analystMarker,
          childAgentId,
          conversationId: chat.conversationId,
          marker,
          parentAgentId,
          status: 'passed',
          tool: 'subagent',
        },
        null,
        2,
      ),
    );
  } finally {
    if (options.cleanup && token) {
      await deleteAgentIfPresent(options.baseUrl, token, parentAgentId, options.timeoutMs);
      await deleteAgentIfPresent(options.baseUrl, token, childAgentId, options.timeoutMs);
      await deleteQaUser({
        baseUrl: options.baseUrl,
        email,
        timeoutMs: options.timeoutMs,
        token,
      });
    }
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
