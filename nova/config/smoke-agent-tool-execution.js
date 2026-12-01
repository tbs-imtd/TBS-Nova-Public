#!/usr/bin/env node
const { randomUUID } = require('crypto');
const {
  assertNovaConfig,
  parseArgs,
  registerAndLogin,
  requestJson,
  startAgentChat,
  waitForFinalEvent,
  walk,
} = require('./smoke-agent-helpers');

function findCalculatorEvidence(messages, expected) {
  let toolCallFound = false;
  let resultFound = false;

  walk(messages, (entry) => {
    const name = entry.name ?? entry.function?.name ?? entry.tool_call?.name;
    const functionName = entry.tool_call?.function?.name;
    if (name === 'calculator' || functionName === 'calculator') {
      toolCallFound = true;
    }

    const output = entry.output ?? entry.function?.output ?? entry.tool_call?.function?.output;
    if (typeof output === 'string' && output.includes(expected)) {
      resultFound = true;
    }
  });

  return { resultFound, toolCallFound };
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
  const email = `nova.tool.qa+${runId}@example.com`;
  const password = `NovaTool${runId}!`;
  const expression = '98765 * 4321 + 6789';
  const expected = String(98765 * 4321 + 6789);
  const marker = `NOVA_TOOL_OK_${runId}`;
  let token;

  try {
    token = await registerAndLogin({
      baseUrl: options.baseUrl,
      email,
      name: 'Nova Tool QA',
      password,
      timeoutMs: options.timeoutMs,
    });

    const config = await assertNovaConfig(options.baseUrl, token, options.timeoutMs);
    const agent = await requestJson(options.baseUrl, '/api/agents', {
      body: {
        dataClassification: 'unclassified',
        description: 'Disposable calculator tool execution smoke agent',
        instructions:
          'You are a calculator QA agent. For every arithmetic request, you must call the calculator tool before answering. After the tool result returns, reply with the requested marker and final number only.',
        model: 'gpt-5.4',
        model_parameters: {},
        name: `Nova Tool Smoke ${runId}`,
        provider: 'azureOpenAI',
        tools: ['calculator'],
      },
      method: 'POST',
      timeoutMs: options.timeoutMs,
      token,
    });

    const chat = await startAgentChat({
      agentId: agent.id,
      baseUrl: options.baseUrl,
      messageId: randomUUID(),
      text: `Use the calculator tool to compute ${expression}. Reply exactly "${marker}: ${expected}".`,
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
    if (!responseText.includes(marker) || !responseText.includes(expected)) {
      throw new Error('Final response did not include the expected marker and calculator result');
    }

    const messages = await requestJson(
      options.baseUrl,
      `/api/messages/${encodeURIComponent(chat.conversationId)}`,
      { token, timeoutMs: options.timeoutMs },
    );
    const evidence = findCalculatorEvidence(messages, expected);
    if (!evidence.toolCallFound || !evidence.resultFound) {
      throw new Error(
        `Persisted messages lacked calculator tool evidence: ${JSON.stringify(evidence)}`,
      );
    }

    console.log(
      JSON.stringify(
        {
          agentId: agent.id,
          appTitle: config.appTitle,
          conversationId: chat.conversationId,
          marker,
          result: expected,
          status: 'passed',
          tool: 'calculator',
        },
        null,
        2,
      ),
    );
  } finally {
    if (options.cleanup && token) {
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
