import { DataClassification } from 'librechat-data-provider';
import {
  normalizeAgentDataClassification,
  haveCompatibleAgentClassifications,
} from './classification';

describe('agent classification compatibility', () => {
  it('normalizes missing legacy classifications to unclassified', () => {
    expect(normalizeAgentDataClassification(undefined)).toBe(DataClassification.unclassified);
  });

  it.each([
    [DataClassification.unclassified, DataClassification.unclassified, true],
    [DataClassification.protected_b, DataClassification.protected_b, true],
    [DataClassification.unclassified, DataClassification.protected_b, false],
    [DataClassification.protected_b, DataClassification.unclassified, false],
  ])('compares %s to %s as %s', (parent, child, expected) => {
    expect(
      haveCompatibleAgentClassifications(
        { dataClassification: parent },
        { dataClassification: child },
      ),
    ).toBe(expected);
  });
});
