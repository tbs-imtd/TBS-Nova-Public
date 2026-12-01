import { FileSources } from './types/files';
import type { DeploymentModelCatalogueEntry } from './model-policy';
import type { TModelVisionConfig } from './config';

type ModelVisionMap = TModelVisionConfig['models'];

/** Runtime provider names that address a catalogue endpoint under another name. */
const endpointAliases: Record<string, string> = {
  azure: 'azureOpenAI',
  azureAssistants: 'azureOpenAI',
  openai: 'openAI',
  assistants: 'openAI',
};

const hasOwn = (record: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

const normalizeEndpoint = (endpoint: string): string => {
  if (hasOwn(endpointAliases, endpoint)) {
    return endpointAliases[endpoint];
  }
  const lowerCaseEndpoint = endpoint.toLowerCase();
  return hasOwn(endpointAliases, lowerCaseEndpoint) ? endpointAliases[lowerCaseEndpoint] : endpoint;
};

/** Prototype-free records keep catalogue identifiers such as `constructor` inert. */
const createRecord = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** Indexes catalogue entries by endpoint and model; the catalogue is the only trusted source. */
export function buildModelVisionMap(
  models: ReadonlyArray<Pick<DeploymentModelCatalogueEntry, 'endpoint' | 'model' | 'capabilities'>>,
): ModelVisionMap {
  const map = createRecord<Record<string, boolean>>();
  for (const entry of models) {
    const endpoint = normalizeEndpoint(entry.endpoint);
    const endpointModels = hasOwn(map, endpoint) ? map[endpoint] : createRecord<boolean>();
    map[endpoint] = endpointModels;
    endpointModels[entry.model] = entry.capabilities.supportsVision === true;
  }
  return map;
}

/**
 * Whether the catalogue allows image input for an endpoint and model. `undefined` means no
 * catalogue or no identifiable model; a model missing from a catalogue is not approved for images.
 */
export function getModelVisionSupport(
  models: ModelVisionMap | null | undefined,
  endpoint: string | null | undefined,
  model: string | null | undefined,
): boolean | undefined {
  if (!models || !endpoint || !model) {
    return undefined;
  }
  const normalizedEndpoint = normalizeEndpoint(endpoint);
  if (!hasOwn(models, normalizedEndpoint)) {
    return false;
  }
  const endpointModels = models[normalizedEndpoint];
  return hasOwn(endpointModels, model) ? endpointModels[model] === true : false;
}

export type VisionInputFileLike = {
  type?: string | null;
  source?: string | null;
  embedded?: boolean | null;
  /** Client-side routing of a pending upload; routed images become tool files, not image input. */
  tool_resource?: string | null;
  metadata?: { codeEnvRef?: unknown; fileIdentifier?: unknown } | null;
};

/**
 * Whether a file reaches the model as image input. Mirrors the attachment categorization in
 * `BaseClient.processAttachments`: extracted text, embedded and code-environment files are sent
 * as text or tool resources, so they never require vision.
 */
export function isVisionInputFile(file: VisionInputFileLike | null | undefined): boolean {
  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
    return false;
  }
  if (file.tool_resource != null && file.tool_resource !== '') {
    return false;
  }
  if (file.source === FileSources.text || file.embedded === true) {
    return false;
  }
  return file.metadata?.codeEnvRef == null && file.metadata?.fileIdentifier == null;
}
