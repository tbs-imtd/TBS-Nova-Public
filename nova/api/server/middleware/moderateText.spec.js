jest.mock('axios', () => ({ ...jest.requireActual('axios'), post: jest.fn() }));

const axios = require('axios');
const { withGuardrailScreeningOff } = require('@librechat/api');
const moderateText = require('./moderateText');

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  jest.clearAllMocks();
});

/**
 * The OpenAI moderation fallback is a separate external provider used only by deployments
 * without guardrails. Turning Nova screening off for a classification in the Admin Center must
 * never send text to it.
 */
describe('moderateText with guardrails deployed', () => {
  it.each(['unclassified', 'protected_b'])(
    'never calls OpenAI moderation when screening is off for %s',
    async (classification) => {
      process.env.GUARDRAILS_ENABLED = 'true';
      process.env.OPENAI_MODERATION = 'true';
      process.env.OPENAI_MODERATION_API_KEY = 'synthetic-key';
      const next = jest.fn();
      await withGuardrailScreeningOff(classification, () =>
        moderateText({ body: { text: 'Synthetic text' } }, {}, next),
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(axios.post).not.toHaveBeenCalled();
    },
  );
});
