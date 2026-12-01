import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { FinOpsPolicySettings, ModelPolicyAuthor } from 'librechat-data-provider';
import { createModels } from '@librechat/data-schemas';
import { createFinOpsPolicyLifecycleService } from './lifecycle';

const author: ModelPolicyAuthor = { id: 'admin-1', displayName: 'Nova Administrator' };
const settings: FinOpsPolicySettings = {
  currency: 'CAD',
  enforcementMode: 'soft_request_boundary',
  organizationMonthlyBudgetCAD: 5000,
  tiers: {
    plus: { monthlyBudgetCAD: 25 },
    pro: { monthlyBudgetCAD: 100 },
  },
  userOverrides: [],
  alerts: {
    thresholdsPercent: [75, 90, 100],
    forecastOverrunEnabled: true,
    recipientEmails: ['finops@example.gc.ca'],
  },
};

const createDraftPayload = (changeSummary: string, nextSettings = settings) => ({
  changeSummary,
  settings: nextSettings,
});

let replicaSet: MongoMemoryReplSet;
let FinOpsPolicy: ReturnType<typeof createModels>['FinOpsPolicy'];
let currentTime: Date;

beforeAll(async () => {
  replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replicaSet.getUri());
  FinOpsPolicy = createModels(mongoose).FinOpsPolicy;
  await FinOpsPolicy.syncIndexes();
});

afterAll(async () => {
  await mongoose.disconnect();
  await replicaSet.stop();
});

beforeEach(async () => {
  await FinOpsPolicy.deleteMany({});
  currentTime = new Date('2026-08-09T14:00:00.000Z');
});

const getService = (onPolicyChanged?: () => void) =>
  createFinOpsPolicyLifecycleService({
    mongoose,
    FinOpsPolicy,
    now: () => new Date(currentTime),
    onPolicyChanged,
  });

describe('FinOps policy lifecycle', () => {
  it('creates one draft and rejects stale updates without overwriting newer work', async () => {
    const service = getService();
    const created = await service.saveDraft(createDraftPayload('Initial envelopes'), author);

    expect(created.policy).toMatchObject({ version: 1, status: 'draft' });
    await expect(
      service.saveDraft(
        {
          ...createDraftPayload('Stale update'),
          expectedVersion: created.policy.version,
          expectedUpdatedAt: '2026-08-09T13:00:00.000Z',
        },
        author,
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'FINOPS_POLICY_DRAFT_CONFLICT',
    });

    currentTime = new Date('2026-08-09T14:05:00.000Z');
    const updated = await service.saveDraft(
      {
        ...createDraftPayload('Reviewed envelopes'),
        expectedVersion: created.policy.version,
        expectedUpdatedAt: created.policy.updatedAt,
      },
      author,
    );
    expect(updated.policy).toMatchObject({
      version: 1,
      changeSummary: 'Reviewed envelopes',
      updatedAt: currentTime.toISOString(),
    });
    await expect(FinOpsPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);
  });

  it('discards only the exact saved draft requested', async () => {
    const service = getService();
    const draft = await service.saveDraft(createDraftPayload('Disposable envelopes'), author);

    await expect(
      service.discardDraft({
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: '2026-08-09T13:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'FINOPS_POLICY_DRAFT_CONFLICT',
    });
    await expect(FinOpsPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);

    await expect(
      service.discardDraft({
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: draft.policy.updatedAt,
      }),
    ).resolves.toEqual({ discardedVersion: draft.policy.version });
    await expect(FinOpsPolicy.countDocuments({ status: 'draft' })).resolves.toBe(0);
  });

  it('publishes a draft atomically and exposes the immutable history entry', async () => {
    const onPolicyChanged = jest.fn();
    const service = getService(onPolicyChanged);
    const draft = await service.saveDraft(createDraftPayload('Initial envelopes'), author);
    currentTime = new Date('2026-08-09T14:10:00.000Z');

    const published = await service.publish(
      {
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: draft.policy.updatedAt,
      },
      author,
    );

    expect(published.policy).toMatchObject({
      version: 1,
      status: 'published',
      publishedBy: author,
      publishedAt: currentTime.toISOString(),
    });
    await expect(service.getState()).resolves.toMatchObject({
      draft: null,
      published: { version: 1, status: 'published' },
    });
    await expect(service.getHistory()).resolves.toMatchObject({
      policies: [{ version: 1, status: 'published' }],
    });
    expect(onPolicyChanged).toHaveBeenCalledTimes(1);
  });

  it('supersedes the active policy and rolls back as a new published version', async () => {
    const onPolicyChanged = jest.fn();
    const service = getService(onPolicyChanged);
    const firstDraft = await service.saveDraft(createDraftPayload('Version one'), author);
    const first = await service.publish(
      {
        expectedVersion: firstDraft.policy.version,
        expectedUpdatedAt: firstDraft.policy.updatedAt,
      },
      author,
    );

    currentTime = new Date('2026-08-09T14:20:00.000Z');
    const secondSettings: FinOpsPolicySettings = {
      ...settings,
      tiers: { ...settings.tiers, pro: { monthlyBudgetCAD: 125 } },
    };
    const secondDraft = await service.saveDraft(
      createDraftPayload('Version two', secondSettings),
      author,
    );
    const second = await service.publish(
      {
        expectedVersion: secondDraft.policy.version,
        expectedUpdatedAt: secondDraft.policy.updatedAt,
      },
      author,
    );

    currentTime = new Date('2026-08-09T14:30:00.000Z');
    const rolledBack = await service.rollback(
      {
        targetVersion: first.policy.version,
        expectedPublishedVersion: second.policy.version,
        changeSummary: 'Restore version one envelopes',
      },
      author,
    );

    expect(rolledBack.policy).toMatchObject({
      version: 3,
      status: 'published',
      changeSummary: 'Restore version one envelopes',
      settings: first.policy.settings,
    });
    const history = await service.getHistory();
    expect(history.policies.map(({ version, status }) => ({ version, status }))).toEqual([
      { version: 3, status: 'published' },
      { version: 2, status: 'superseded' },
      { version: 1, status: 'superseded' },
    ]);
    expect(onPolicyChanged).toHaveBeenCalledTimes(3);
  });

  it('preserves an existing operator draft instead of rolling back over it', async () => {
    const service = getService();
    const firstDraft = await service.saveDraft(createDraftPayload('Version one'), author);
    const first = await service.publish(
      {
        expectedVersion: firstDraft.policy.version,
        expectedUpdatedAt: firstDraft.policy.updatedAt,
      },
      author,
    );
    await service.saveDraft(createDraftPayload('Unsaved operator work'), author);

    await expect(
      service.rollback(
        {
          targetVersion: first.policy.version,
          expectedPublishedVersion: first.policy.version,
          changeSummary: 'Unsafe rollback',
        },
        author,
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'FINOPS_POLICY_DRAFT_EXISTS',
    });
    await expect(FinOpsPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);
  });
});
