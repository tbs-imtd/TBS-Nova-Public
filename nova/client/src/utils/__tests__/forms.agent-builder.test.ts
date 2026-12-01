import { describe, expect, it } from '@jest/globals';
import { Tools } from 'librechat-data-provider';
import { buildAgentToolsPayload, resolveAgentProviderValue, processAgentOption } from '../forms';

describe('resolveAgentProviderValue', () => {
  it('returns the raw string when provider is already a string', () => {
    expect(resolveAgentProviderValue('openAI')).toBe('openAI');
  });

  it('returns option.value when provider is an option object', () => {
    expect(resolveAgentProviderValue({ label: 'OpenAI', value: 'openAI' } as any)).toBe('openAI');
  });

  it('returns an empty string for undefined or malformed values', () => {
    expect(resolveAgentProviderValue(undefined)).toBe('');
    expect(resolveAgentProviderValue({ label: 'OpenAI' } as any)).toBe('');
  });
});

describe('buildAgentToolsPayload', () => {
  it('adds capability tools and de-duplicates repeated ids', () => {
    const tools = buildAgentToolsPayload({
      tools: [Tools.execute_code, 'custom_tool'],
      execute_code: true,
      file_search: true,
      web_search: true,
    } as any);

    // Set-backed assembly ensures capability ids appear only once.
    expect(tools).toEqual(
      expect.arrayContaining([Tools.execute_code, Tools.file_search, Tools.web_search, 'custom_tool']),
    );
    expect(tools.filter((tool) => tool === Tools.execute_code)).toHaveLength(1);
  });

  it('does not mutate the original tools array from form state', () => {
    const originalTools = ['custom_tool'];
    const result = buildAgentToolsPayload({
      tools: originalTools,
      execute_code: true,
      file_search: false,
      web_search: false,
    } as any);

    expect(originalTools).toEqual(['custom_tool']);
    expect(result).toEqual(expect.arrayContaining(['custom_tool', Tools.execute_code]));
  });
});

describe('processAgentOption context files', () => {
  const agentWithContextFile = {
    id: 'agent-1',
    tool_resources: { context: { file_ids: ['file-1'] } },
  } as any;

  it('resolves a context file when its metadata is present in fileMap', () => {
    const result = processAgentOption({
      agent: agentWithContextFile,
      fileMap: {
        'file-1': { file_id: 'file-1', filename: 'doc.pdf', type: 'application/pdf' } as any,
      },
    });

    expect(result.context_files).toEqual([
      ['file-1', expect.objectContaining({ file_id: 'file-1', filename: 'doc.pdf' })],
    ]);
  });

  it('does not emit a placeholder file when metadata is missing from fileMap', () => {
    // Simulates the post-deletion window: the id still lingers in tool_resources
    // but the file has been pruned from the map. A placeholder here would render as
    // a ghost "document" icon in the agent builder that lingers until a page refresh.
    const result = processAgentOption({
      agent: agentWithContextFile,
      fileMap: {},
    });

    expect(result.context_files).toEqual([]);
  });
});
