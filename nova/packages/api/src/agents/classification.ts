import { DataClassification } from 'librechat-data-provider';
import type { Agent } from 'librechat-data-provider';

export function normalizeAgentDataClassification(
  value: Agent['dataClassification'] | null | undefined,
): DataClassification {
  return value === DataClassification.protected_b
    ? DataClassification.protected_b
    : DataClassification.unclassified;
}

export function haveCompatibleAgentClassifications(
  parent: Pick<Agent, 'dataClassification'>,
  child: Pick<Agent, 'dataClassification'>,
): boolean {
  return (
    normalizeAgentDataClassification(parent.dataClassification) ===
    normalizeAgentDataClassification(child.dataClassification)
  );
}
