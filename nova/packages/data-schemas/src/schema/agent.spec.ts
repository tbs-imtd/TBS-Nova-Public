import { AGENT_DESCRIPTION_MAX_LENGTH } from 'librechat-data-provider';
import agentSchema from './agent';

describe('agentSchema description limits', () => {
  it.each(['description', 'description_en', 'description_fr'])(
    'enforces the shared limit for %s',
    (path) => {
      expect(agentSchema.path(path).options.maxlength).toBe(AGENT_DESCRIPTION_MAX_LENGTH);
    },
  );
});
