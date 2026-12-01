import { FileSources } from './types/files';
import { buildModelVisionMap, getModelVisionSupport, isVisionInputFile } from './model-vision';

const entry = (endpoint: string, model: string, supportsVision: boolean) => ({
  endpoint,
  model,
  capabilities: {
    classifications: ['unclassified' as const],
    reasoningEfforts: [],
    verbosityLevels: [],
    supportsTools: true,
    supportsVision,
    supportsCodeInterpreter: false,
    supportsWebSearch: false,
    supportsDeepResearch: false,
  },
});

describe('getModelVisionSupport', () => {
  const models = buildModelVisionMap([
    entry('azureOpenAI', 'gpt-6-luna', true),
    entry('azureOpenAI', 'cohere-command-a', false),
  ]);

  it('reads support from the catalogue entry, including provider aliases', () => {
    expect(getModelVisionSupport(models, 'azureOpenAI', 'gpt-6-luna')).toBe(true);
    expect(getModelVisionSupport(models, 'azure', 'gpt-6-luna')).toBe(true);
    expect(getModelVisionSupport(models, 'azureOpenAI', 'cohere-command-a')).toBe(false);
  });

  it('treats models outside the catalogue as unsupported and missing input as unknown', () => {
    expect(getModelVisionSupport(models, 'azureOpenAI', 'unlisted')).toBe(false);
    expect(getModelVisionSupport(models, 'openAI', 'gpt-6-luna')).toBe(false);
    expect(getModelVisionSupport(models, 'azureOpenAI', 'constructor')).toBe(false);
    expect(getModelVisionSupport(models, 'constructor', 'gpt-6-luna')).toBe(false);
    expect(getModelVisionSupport(undefined, 'azureOpenAI', 'gpt-6-luna')).toBeUndefined();
    expect(getModelVisionSupport(models, 'azureOpenAI', undefined)).toBeUndefined();
  });

  it('serializes to plain JSON for the startup config', () => {
    expect(JSON.parse(JSON.stringify(models))).toEqual({
      azureOpenAI: { 'gpt-6-luna': true, 'cohere-command-a': false },
    });
  });
});

describe('isVisionInputFile', () => {
  it('accepts only images that are sent to the model as image input', () => {
    expect(isVisionInputFile({ type: 'image/png' })).toBe(true);
    expect(isVisionInputFile({ type: 'application/pdf' })).toBe(false);
    expect(isVisionInputFile({ type: 'image/png', tool_resource: 'execute_code' })).toBe(false);
    expect(isVisionInputFile({ type: 'image/png', source: FileSources.text })).toBe(false);
    expect(isVisionInputFile({ type: 'image/png', embedded: true })).toBe(false);
    expect(isVisionInputFile({ type: 'image/png', metadata: { codeEnvRef: {} } })).toBe(false);
    expect(isVisionInputFile({ type: 'image/png', metadata: { fileIdentifier: 'f' } })).toBe(false);
    expect(isVisionInputFile(undefined)).toBe(false);
  });
});
