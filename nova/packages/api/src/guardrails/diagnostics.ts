import { logger } from '@librechat/data-schemas';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { GuardrailError } from './errors';
import { getGuardrailError } from './errors';

/** Tool identifiers are model/configuration controlled: only fixed Nova names may be logged. */
const toolKinds = [
  'skill',
  'bash_tool',
  'execute_code',
  'publish_artifact',
  'read_file',
  'create_file',
  'edit_file',
  'list_files',
  'web_search',
  'file_search',
  'tool_search',
  'subagent',
] as const;
export type GuardrailToolKind = (typeof toolKinds)[number] | 'other';
const knownTools: ReadonlySet<string> = new Set(toolKinds);
const referencePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Correlation fields are identifiers, never arbitrary caller-provided labels. */
export function guardrailDiagnosticReference(value: unknown): string {
  return typeof value === 'string' && referencePattern.test(value) ? value.toLowerCase() : 'none';
}

export function guardrailToolKind(name: unknown): GuardrailToolKind {
  return typeof name === 'string' && knownTools.has(name) ? (name as GuardrailToolKind) : 'other';
}

type GuardrailBoundary =
  | 'tool_input'
  | 'tool_execution'
  | 'tool_output'
  | 'artifact_content'
  | 'artifact_publication';

type GuardrailOperation = { boundary: GuardrailBoundary; tool?: GuardrailToolKind };
const operationScope = new AsyncLocalStorage<GuardrailOperation>();
const loggedErrors = new WeakSet<GuardrailError>();

/** Diagnostic context only; never sent to the evaluator, persisted as approval, or used to allow. */
export async function withGuardrailOperation<T>(
  operation: { boundary: GuardrailBoundary; toolName?: unknown },
  callback: () => Promise<T>,
): Promise<T> {
  const tool =
    operation.toolName === undefined
      ? operationScope.getStore()?.tool
      : guardrailToolKind(operation.toolName);
  return operationScope.run({ boundary: operation.boundary, tool }, async () => {
    try {
      return await callback();
    } catch (error) {
      const failure = getGuardrailError(error);
      if (failure && !loggedErrors.has(failure)) {
        loggedErrors.add(failure);
        try {
          logger.warn(
            `guardrails.operation.rejected${guardrailOperationFields()} error_reference=${guardrailDiagnosticReference(failure.guardrail.errorId)}`,
          );
        } catch {
          // Diagnostics must never replace the refusal or turn it into an approval.
        }
      }
      throw error;
    }
  });
}

export function guardrailOperationFields(): string {
  const operation = operationScope.getStore();
  return operation ? ` boundary=${operation.boundary} tool=${operation.tool ?? 'none'}` : '';
}
