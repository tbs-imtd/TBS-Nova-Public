const mongoose = require('mongoose');
const {
  NovaModelCatalogueError,
  NovaModelClassificationError,
} = require('~/server/services/NovaModelCatalogueService');

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
  },
}));

jest.mock('~/server/services/ProtectedBService', () => ({
  GuardrailsEnablementConflictError: class GuardrailsEnablementConflictError extends Error {},
  getGuardrailsEnablementConfig: jest.fn(),
  upsertGuardrailsEnablementConfig: jest.fn(),
  JailbreakPolicyConflictError: class JailbreakPolicyConflictError extends Error {},
  getJailbreakPolicyConfig: jest.fn(),
  upsertJailbreakPolicyConfig: jest.fn(),
  ContentSafetyThresholdsConflictError: class ContentSafetyThresholdsConflictError extends Error {},
  getClassificationPoliciesConfig: jest.fn(),
  getContentSafetyThresholdsConfig: jest.fn(),
  getProtectedBSelectableModels: jest.fn(),
  getProtectedBSelectableTools: jest.fn(),
  upsertClassificationPoliciesConfig: jest.fn(),
  upsertContentSafetyThresholdsConfig: jest.fn(),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackAuditEvent: jest.fn(),
}));

const {
  GuardrailsEnablementConflictError,
  getGuardrailsEnablementConfig,
  upsertGuardrailsEnablementConfig,
  JailbreakPolicyConflictError,
  getJailbreakPolicyConfig,
  upsertJailbreakPolicyConfig,
  ContentSafetyThresholdsConflictError,
  getClassificationPoliciesConfig,
  getContentSafetyThresholdsConfig,
  getProtectedBSelectableModels,
  getProtectedBSelectableTools,
  upsertClassificationPoliciesConfig,
  upsertContentSafetyThresholdsConfig,
} = require('~/server/services/ProtectedBService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const {
  getProtectedBSettings,
  updateProtectedBSettings,
  updateJailbreakPolicy,
  updateGuardrailsEnablement,
  updateContentSafetyThresholds,
} = require('./ProtectedBAdminController');

describe('ProtectedBAdminController', () => {
  let originalUserModel;
  let req;
  let res;

  beforeEach(() => {
    jest.clearAllMocks();
    getClassificationPoliciesConfig.mockResolvedValue({ policies: {} });
    originalUserModel = mongoose.models.User;
    req = {
      body: {},
      user: { _id: 'admin-user-id' },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
  });

  afterEach(() => {
    if (originalUserModel) {
      mongoose.models.User = originalUserModel;
      return;
    }

    delete mongoose.models.User;
  });

  it.each([401, 403, 502, 503])(
    'does not write settings when the catalogue fails with %s',
    async (status) => {
      req.body = { policies: { protected_b: {}, unclassified: {} } };
      getProtectedBSelectableModels.mockRejectedValueOnce(new NovaModelCatalogueError(status));
      await updateProtectedBSettings(req, res);
      expect(upsertClassificationPoliciesConfig).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(status);
    },
  );

  it('rejects unsupported classification grants before writing policy', async () => {
    req.body = { policies: { protected_b: { allowedModels: { azureOpenAI: ['gpt-6-sol'] } } } };
    getProtectedBSelectableModels.mockRejectedValueOnce(new NovaModelClassificationError());
    await updateProtectedBSettings(req, res);
    expect(getProtectedBSelectableModels).toHaveBeenCalledWith(req, {
      policies: req.body.policies,
      existingPolicies: {},
    });
    expect(upsertClassificationPoliciesConfig).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('returns updater name and email when fetching settings', async () => {
    getClassificationPoliciesConfig.mockResolvedValue({
      policies: {
        protected_b: {
          enabled: true,
          allowedModels: { openAI: ['gpt-5'] },
          allowedTools: ['file_search'],
          allowActions: true,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: false,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
      cabinetConfidenceCaveatEnabled: true,
      updatedAt: '2026-03-30T12:00:00.000Z',
      updatedBy: 'admin-user-id',
    });
    getProtectedBSelectableModels.mockResolvedValue({ openAI: ['gpt-5'] });
    getProtectedBSelectableTools.mockResolvedValue(['file_search']);
    mongoose.models.User = {
      findById: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            name: 'Admin User',
            email: 'admin@example.com',
          }),
        }),
      }),
    };

    await getProtectedBSettings(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      policies: {
        protected_b: {
          enabled: true,
          allowedModels: { openAI: ['gpt-5'] },
          allowedTools: ['file_search'],
          allowActions: true,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: false,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
      cabinetConfidenceCaveatEnabled: true,
      updatedAt: '2026-03-30T12:00:00.000Z',
      updatedBy: 'admin-user-id',
      updatedByName: 'Admin User',
      updatedByEmail: 'admin@example.com',
      availableModels: { openAI: ['gpt-5'] },
      availableTools: ['file_search'],
    });
  });

  it('returns updater metadata after saving settings', async () => {
    req.body = {
      policies: {
        protected_b: {
          enabled: false,
          allowedModels: { openAI: ['gpt-5'] },
          allowedTools: ['file_search'],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: { openAI: ['gpt-4.1'] },
          allowedTools: ['execute_code'],
          allowActions: true,
          defaultAgentId: null,
        },
      },
    };
    upsertClassificationPoliciesConfig.mockResolvedValue({
      policies: {
        protected_b: {
          enabled: false,
          allowedModels: { openAI: ['gpt-5'] },
          allowedTools: ['file_search'],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: { openAI: ['gpt-4.1'] },
          allowedTools: ['execute_code'],
          allowActions: true,
          defaultAgentId: null,
        },
      },
      cabinetConfidenceCaveatEnabled: true,
      updatedAt: '2026-03-30T13:00:00.000Z',
      updatedBy: 'admin-user-id',
    });
    getProtectedBSelectableModels.mockResolvedValue({ openAI: ['gpt-5'] });
    getProtectedBSelectableTools.mockResolvedValue(['file_search']);
    mongoose.models.User = {
      findById: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            name: 'Admin User',
            email: 'admin@example.com',
          }),
        }),
      }),
    };

    await updateProtectedBSettings(req, res);

    expect(upsertClassificationPoliciesConfig).toHaveBeenCalledWith({
      policies: req.body.policies,
      cabinetConfidenceCaveatEnabled: undefined,
      updatedBy: 'admin-user-id',
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      policies: req.body.policies,
      cabinetConfidenceCaveatEnabled: true,
      updatedAt: '2026-03-30T13:00:00.000Z',
      updatedBy: 'admin-user-id',
      updatedByName: 'Admin User',
      updatedByEmail: 'admin@example.com',
      availableModels: { openAI: ['gpt-5'] },
      availableTools: ['file_search'],
    });
  });

  describe('cabinet confidence caveat flag', () => {
    beforeEach(() => {
      getProtectedBSelectableModels.mockResolvedValue({});
      getProtectedBSelectableTools.mockResolvedValue([]);
      delete mongoose.models.User;
    });

    it('reports the label as hidden when no value is stored', async () => {
      await getProtectedBSettings(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ cabinetConfidenceCaveatEnabled: false }),
      );
    });

    it.each([true, false])('persists and returns %s', async (value) => {
      req.body = { policies: {}, cabinetConfidenceCaveatEnabled: value };
      upsertClassificationPoliciesConfig.mockResolvedValue({
        policies: {},
        cabinetConfidenceCaveatEnabled: value,
      });

      await updateProtectedBSettings(req, res);

      expect(upsertClassificationPoliciesConfig).toHaveBeenCalledWith(
        expect.objectContaining({ cabinetConfidenceCaveatEnabled: value }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ cabinetConfidenceCaveatEnabled: value }),
      );
    });

    it.each(['true', 1, null, {}])(
      'rejects %p without reading or writing settings',
      async (value) => {
        req.body = { policies: {}, cabinetConfidenceCaveatEnabled: value };

        await updateProtectedBSettings(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ message: 'Invalid Protected B settings payload' });
        expect(getClassificationPoliciesConfig).not.toHaveBeenCalled();
        expect(upsertClassificationPoliciesConfig).not.toHaveBeenCalled();
      },
    );
  });

  describe('Content Safety thresholds', () => {
    const allMedium = { hate: 'medium', sexual: 'medium', violence: 'medium', selfHarm: 'medium' };
    const previous = { unclassified: allMedium, protected_b: allMedium };
    const thresholds = {
      unclassified: { ...allMedium, hate: 'high', sexual: '3' },
      protected_b: { ...allMedium, selfHarm: 'low' },
    };

    beforeEach(() => {
      delete mongoose.models.User;
      req.body = { thresholds, expectedUpdatedAt: null };
      getContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds: previous,
        updatedAt: null,
        updatedBy: null,
      });
    });

    const expectConflict = () => {
      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        error_code: 'CONTENT_SAFETY_THRESHOLDS_CONFLICT',
        message: expect.stringMatching(/Another administrator .* \/ Un autre administrateur/),
      });
    };

    it('saves when the loaded version still matches the stored one', async () => {
      const loadedAt = '2026-11-02T14:30:00.000Z';
      req.body = { thresholds, expectedUpdatedAt: loadedAt };
      getContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds: previous,
        updatedAt: loadedAt,
        updatedBy: 'other-admin-id',
      });
      upsertContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds,
        updatedAt: '2026-11-16T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateContentSafetyThresholds(req, res);

      expect(upsertContentSafetyThresholdsConfig).toHaveBeenCalledWith({
        thresholds,
        updatedBy: 'admin-user-id',
        expectedUpdatedAt: loadedAt,
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('rejects a stale version with 409 without writing or auditing', async () => {
      getContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds: previous,
        updatedAt: '2026-11-16T11:59:00.000Z',
        updatedBy: 'other-admin-id',
      });

      await updateContentSafetyThresholds(req, res);

      expect(upsertContentSafetyThresholdsConfig).not.toHaveBeenCalled();
      expectConflict();
    });

    it('returns 409 without auditing when another save wins the conditional write', async () => {
      upsertContentSafetyThresholdsConfig.mockRejectedValue(
        new ContentSafetyThresholdsConflictError(),
      );

      await updateContentSafetyThresholds(req, res);

      expect(upsertContentSafetyThresholdsConfig).toHaveBeenCalledTimes(1);
      expectConflict();
    });

    it('audits previous and new values and flags loosened screening', async () => {
      upsertContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds,
        updatedAt: '2026-11-16T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateContentSafetyThresholds(req, res);

      expect(upsertContentSafetyThresholdsConfig).toHaveBeenCalledWith({
        thresholds,
        updatedBy: 'admin-user-id',
        expectedUpdatedAt: null,
      });
      expect(trackAuditEvent).toHaveBeenCalledWith(req, {
        eventName: 'audit.admin.content_safety_thresholds_changed',
        category: 'admin',
        outcome: 'success',
        metadata: {
          action: 'content_safety_thresholds_update',
          previousThresholds: previous,
          thresholds,
          changedCells: ['unclassified.hate', 'unclassified.sexual', 'protected_b.selfHarm'],
          loosened: true,
        },
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('does not flag loosening when every change raises the filter strength', async () => {
      // medium (strength 4) to 3 and 1 block lower Azure scores, so screening only tightens.
      const tightened = {
        unclassified: { ...allMedium, violence: '3' },
        protected_b: { ...allMedium, hate: '1' },
      };
      req.body = { thresholds: tightened, expectedUpdatedAt: null };
      upsertContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds: tightened,
        updatedAt: '2026-11-16T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateContentSafetyThresholds(req, res);

      expect(trackAuditEvent).toHaveBeenCalledWith(
        req,
        expect.objectContaining({
          metadata: expect.objectContaining({
            changedCells: ['unclassified.violence', 'protected_b.hate'],
            loosened: false,
          }),
        }),
      );
    });

    it('flags loosening when a strength drops to an odd cutoff', async () => {
      // medium (strength 4, cutoff 4) to 5 (strength 3) lets score-4 content through.
      const loosened = { unclassified: { ...allMedium, hate: '5' }, protected_b: allMedium };
      req.body = { thresholds: loosened, expectedUpdatedAt: null };
      upsertContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds: loosened,
        updatedAt: '2026-11-16T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateContentSafetyThresholds(req, res);

      expect(trackAuditEvent).toHaveBeenCalledWith(
        req,
        expect.objectContaining({
          metadata: expect.objectContaining({
            changedCells: ['unclassified.hate'],
            loosened: true,
          }),
        }),
      );
    });

    it('returns a generic error without auditing when storage fails', async () => {
      upsertContentSafetyThresholdsConfig.mockRejectedValue(new Error('mongodb://secret@host'));

      await updateContentSafetyThresholds(req, res);

      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('secret');
    });

    it('still saves when the audit sink throws', async () => {
      upsertContentSafetyThresholdsConfig.mockResolvedValue({
        thresholds,
        updatedAt: null,
        updatedBy: null,
      });
      trackAuditEvent.mockImplementationOnce(() => {
        throw new Error('sink unavailable');
      });

      await updateContentSafetyThresholds(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe('Jailbreak policy', () => {
    const previous = { unclassified: 'strict', protected_b: 'standard' };
    const policy = { unclassified: 'standard', protected_b: 'strict' };

    beforeEach(() => {
      delete mongoose.models.User;
      req.body = { policy, expectedUpdatedAt: null };
      getJailbreakPolicyConfig.mockResolvedValue({
        policy: previous,
        updatedAt: null,
        updatedBy: null,
      });
    });

    it('audits previous and new levels and flags leaving strict as loosened', async () => {
      upsertJailbreakPolicyConfig.mockResolvedValue({
        policy,
        updatedAt: '2026-11-25T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateJailbreakPolicy(req, res);

      expect(upsertJailbreakPolicyConfig).toHaveBeenCalledWith({
        policy,
        updatedBy: 'admin-user-id',
        expectedUpdatedAt: null,
      });
      expect(trackAuditEvent).toHaveBeenCalledWith(req, {
        eventName: 'audit.admin.jailbreak_policy_changed',
        category: 'admin',
        outcome: 'success',
        metadata: {
          action: 'jailbreak_policy_update',
          previousPolicy: previous,
          policy,
          changedClassifications: ['unclassified', 'protected_b'],
          loosened: true,
        },
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('does not flag tightening to strict as loosened', async () => {
      getJailbreakPolicyConfig.mockResolvedValue({
        policy: { unclassified: 'standard', protected_b: 'standard' },
        updatedAt: null,
        updatedBy: null,
      });
      upsertJailbreakPolicyConfig.mockResolvedValue({
        policy,
        updatedAt: '2026-11-25T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateJailbreakPolicy(req, res);

      expect(trackAuditEvent.mock.calls[0][1].metadata).toMatchObject({
        changedClassifications: ['protected_b'],
        loosened: false,
      });
    });

    it('returns 409 without writing or auditing on a stale or lost version', async () => {
      getJailbreakPolicyConfig.mockResolvedValueOnce({
        policy: previous,
        updatedAt: '2026-11-25T11:59:00.000Z',
        updatedBy: 'other-admin-id',
      });
      await updateJailbreakPolicy(req, res);
      expect(upsertJailbreakPolicyConfig).not.toHaveBeenCalled();

      upsertJailbreakPolicyConfig.mockRejectedValueOnce(new JailbreakPolicyConflictError());
      await updateJailbreakPolicy(req, res);

      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status.mock.calls).toEqual([[409], [409]]);
      expect(res.json).toHaveBeenCalledWith({
        error_code: 'JAILBREAK_POLICY_CONFLICT',
        message: expect.stringMatching(/Another administrator .* \/ Un autre administrateur/),
      });
    });

    it('returns a generic error without auditing when storage fails', async () => {
      upsertJailbreakPolicyConfig.mockRejectedValue(new Error('mongodb://secret@host'));

      await updateJailbreakPolicy(req, res);

      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('secret');
    });
  });
  describe('Guardrail screening enablement', () => {
    const allOn = { unclassified: true, protected_b: true };
    const enabled = { unclassified: false, protected_b: true };

    beforeEach(() => {
      delete mongoose.models.User;
      req.body = { enabled, expectedUpdatedAt: null };
      getGuardrailsEnablementConfig.mockResolvedValue({
        enabled: allOn,
        updatedAt: null,
        updatedBy: null,
      });
    });

    it('audits only switch states and flags turning screening off', async () => {
      upsertGuardrailsEnablementConfig.mockResolvedValue({
        enabled,
        updatedAt: '2026-11-25T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateGuardrailsEnablement(req, res);

      expect(upsertGuardrailsEnablementConfig).toHaveBeenCalledWith({
        enabled,
        updatedBy: 'admin-user-id',
        expectedUpdatedAt: null,
      });
      expect(trackAuditEvent).toHaveBeenCalledWith(req, {
        eventName: 'audit.admin.guardrails_enablement_changed',
        category: 'admin',
        outcome: 'success',
        metadata: {
          action: 'guardrails_enablement_update',
          previousEnabled: allOn,
          enabled,
          changedClassifications: ['unclassified'],
          disabled: true,
        },
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ enabled, updatedAt: '2026-11-25T12:00:00.000Z' }),
      );
    });

    it('does not flag turning screening back on as disabling', async () => {
      getGuardrailsEnablementConfig.mockResolvedValue({
        enabled,
        updatedAt: '2026-11-25T12:00:00.000Z',
        updatedBy: 'admin-user-id',
      });
      req.body = { enabled: allOn, expectedUpdatedAt: '2026-11-25T12:00:00.000Z' };
      upsertGuardrailsEnablementConfig.mockResolvedValue({
        enabled: allOn,
        updatedAt: '2026-11-25T12:05:00.000Z',
        updatedBy: 'admin-user-id',
      });

      await updateGuardrailsEnablement(req, res);

      expect(trackAuditEvent.mock.calls[0][1].metadata).toMatchObject({
        changedClassifications: ['unclassified'],
        disabled: false,
      });
    });

    it.each([
      [
        'a string boolean',
        { enabled: { ...enabled, unclassified: 'false' }, expectedUpdatedAt: null },
      ],
      ['a missing classification', { enabled: { protected_b: true }, expectedUpdatedAt: null }],
      ['a missing version', { enabled }],
    ])('rejects %s with a bilingual 400 without reading or writing', async (_label, body) => {
      req.body = body;

      await updateGuardrailsEnablement(req, res);

      expect(getGuardrailsEnablementConfig).not.toHaveBeenCalled();
      expect(upsertGuardrailsEnablementConfig).not.toHaveBeenCalled();
      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error_code: 'INVALID_GUARDRAILS_ENABLEMENT',
        message: expect.stringMatching(/Guardrail screening .* \/ Le filtrage/),
      });
    });

    it('returns 409 without writing or auditing on a stale or lost version', async () => {
      getGuardrailsEnablementConfig.mockResolvedValueOnce({
        enabled: allOn,
        updatedAt: '2026-11-25T11:59:00.000Z',
        updatedBy: 'other-admin-id',
      });
      await updateGuardrailsEnablement(req, res);
      expect(upsertGuardrailsEnablementConfig).not.toHaveBeenCalled();

      upsertGuardrailsEnablementConfig.mockRejectedValueOnce(
        new GuardrailsEnablementConflictError(),
      );
      await updateGuardrailsEnablement(req, res);

      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status.mock.calls).toEqual([[409], [409]]);
      expect(res.json).toHaveBeenCalledWith({
        error_code: 'GUARDRAILS_ENABLEMENT_CONFLICT',
        message: expect.stringMatching(/Another administrator .* \/ Un autre administrateur/),
      });
    });

    it('returns a generic error without auditing when storage fails', async () => {
      upsertGuardrailsEnablementConfig.mockRejectedValue(new Error('mongodb://secret@host'));

      await updateGuardrailsEnablement(req, res);

      expect(trackAuditEvent).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('secret');
    });
  });
});
