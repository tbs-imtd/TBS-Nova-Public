import { Types } from 'mongoose';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  INVALID_GUARDRAIL_RETRY,
  omitGuardrailRetrySkill,
  parseGuardrailSkillRetry,
  validateGuardrailSkillRetry,
} from './guardrailRetry';

const skillId = '65f0c0ffee0000000000abcd';

describe('parseGuardrailSkillRetry', () => {
  it('returns the skill id of a well-formed retry and nothing for ordinary requests', () => {
    expect(parseGuardrailSkillRetry({ guardrailRetry: { skillId } })).toBe(skillId);
    expect(parseGuardrailSkillRetry({})).toBeUndefined();
    expect(parseGuardrailSkillRetry(undefined)).toBeUndefined();
    expect(parseGuardrailSkillRetry({ guardrailRetry: null })).toBeUndefined();
  });

  it.each([
    ['a non-object', 'retry'],
    ['a missing id', {}],
    ['an id list', { skillId: [skillId] }],
    ['an uppercase id', { skillId: skillId.toUpperCase() }],
    ['a name instead of an id', { skillId: 'flagged-skill' }],
    ['a query operator', { skillId: { $ne: null } }],
    ['extra fields', { skillId, skillIds: [skillId] }],
  ])('rejects %s', (_case, guardrailRetry) => {
    expect(parseGuardrailSkillRetry({ guardrailRetry })).toBeNull();
  });

  it('rejects retries that would replay earlier assistant output or tool calls', () => {
    expect(parseGuardrailSkillRetry({ guardrailRetry: { skillId }, isContinued: true })).toBeNull();
    expect(
      parseGuardrailSkillRetry({
        guardrailRetry: { skillId },
        editedContent: { index: 0, type: 'text', text: 'x' },
      }),
    ).toBeNull();
  });
});

describe('omitGuardrailRetrySkill', () => {
  it('removes only the flagged id and never adds one', () => {
    const flagged = new Types.ObjectId(skillId);
    const kept = new Types.ObjectId();
    expect(omitGuardrailRetrySkill([flagged, kept], skillId)).toEqual([kept]);
    expect(omitGuardrailRetrySkill([kept], skillId)).toEqual([kept]);
    expect(omitGuardrailRetrySkill([flagged, kept], undefined)).toEqual([flagged, kept]);
  });
});

describe('validateGuardrailSkillRetry', () => {
  const respond = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
  };

  it('moves a valid retry to a server-owned field before screening', () => {
    const req = { body: { text: 'hi', guardrailRetry: { skillId } } } as unknown as ServerRequest;
    const res = respond();
    const next = jest.fn();
    validateGuardrailSkillRetry(req, res as unknown as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.guardrailSkillRetry).toBe(skillId);
    expect(req.body).toEqual({ text: 'hi' });
    expect(res.status).not.toHaveBeenCalled();
  });

  it('ignores a client attempt to set the server-owned field directly', () => {
    const req = {
      body: { text: 'hi' },
      guardrailSkillRetry: skillId,
    } as unknown as ServerRequest;
    const next = jest.fn();
    validateGuardrailSkillRetry(req, respond() as unknown as Response, next);
    expect(req.guardrailSkillRetry).toBeUndefined();
    expect(next).toHaveBeenCalledWith();
  });

  it('refuses a malformed retry with a content-free error', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const req = {
      body: { text: 'secret request', guardrailRetry: { skillId: 'secret request' } },
    } as unknown as ServerRequest;
    const res = respond();
    const next = jest.fn();
    validateGuardrailSkillRetry(req, res as unknown as Response, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: INVALID_GUARDRAIL_RETRY,
      code: INVALID_GUARDRAIL_RETRY,
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret request');
    warn.mockRestore();
  });
});
