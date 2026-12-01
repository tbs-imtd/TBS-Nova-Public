import mongoose from 'mongoose';
import { FINOPS_POLICY_SCHEMA_VERSION } from 'librechat-data-provider';
import finOpsPolicySchema from './finOpsPolicy';

const FinOpsPolicy = mongoose.model('FinOpsPolicySchemaTest', finOpsPolicySchema);
const timestamp = new Date('2026-08-09T12:00:00.000Z');
const author = { id: 'admin-1', displayName: 'Nova Admin' };

const createPolicy = () =>
  new FinOpsPolicy({
    schemaVersion: FINOPS_POLICY_SCHEMA_VERSION,
    scope: { kind: 'global', key: 'global' },
    version: 1,
    status: 'published',
    changeSummary: 'Initial FinOps envelopes',
    settings: {
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      organizationMonthlyBudgetCAD: 25_000,
      tiers: {
        plus: { monthlyBudgetCAD: 25 },
        pro: { monthlyBudgetCAD: 100 },
      },
      userOverrides: [{ userId: 'user-1', monthlyBudgetCAD: 150 }],
      alerts: {
        thresholdsPercent: [75, 90, 100],
        forecastOverrunEnabled: true,
        recipientEmails: ['finops@example.com'],
      },
    },
    createdBy: author,
    createdAt: timestamp,
    updatedBy: author,
    updatedAt: timestamp,
    publishedBy: author,
    publishedAt: timestamp,
  });

describe('finOpsPolicySchema', () => {
  it('accepts versioned CAD soft-boundary envelopes', async () => {
    await expect(createPolicy().validate()).resolves.toBeUndefined();
  });

  it('rejects duplicate user overrides', async () => {
    const policy = createPolicy();
    policy.settings.userOverrides.push({ userId: 'user-1', monthlyBudgetCAD: 175 });

    await expect(policy.validate()).rejects.toThrow(
      'FinOps user envelope overrides must have unique user IDs',
    );
  });
});
