/**
 * @jest-environment jsdom
 */
import { describe, it, expect, jest } from '@jest/globals';
import { Constants, ReasoningEffort, type Agent } from 'librechat-data-provider';
import type { FieldNamesMarkedBoolean } from 'react-hook-form';
import type { AgentForm } from '~/common';
import type { AgentModelParameters } from 'librechat-data-provider';
import {
  composeAgentUpdatePayload,
  persistAvatarChanges,
  isAvatarUploadOnlyDirty,
} from '../AgentPanel';

type UploadAvatarFn = Parameters<typeof persistAvatarChanges>[0]['uploadAvatar'];

const createModelParameters = (): AgentModelParameters => ({
  temperature: null,
  maxContextTokens: null,
  max_context_tokens: null,
  max_output_tokens: null,
  top_p: null,
  frequency_penalty: null,
  presence_penalty: null,
});

const createUploadAvatar = () => jest.fn<UploadAvatarFn>();

const createForm = (): AgentForm => ({
  agent: undefined,
  id: 'agent_123',
  name: 'Agent',
  description: null,
  instructions: null,
  reasoning_effort: undefined,
  allow_reasoning_effort_override: true,
  model: 'gpt-4',
  model_parameters: createModelParameters(),
  tools: [],
  provider: 'openai',
  agent_ids: [],
  edges: [],
  end_after_tools: false,
  hide_sequential_outputs: false,
  recursion_limit: undefined,
  category: 'general',
  visibility: 'private',
  visualMode: 'category',
  iconKey: '',
  support_contact: undefined,
  artifacts: '',
  execute_code: false,
  file_search: false,
  web_search: false,
  avatar_file: null,
  avatar_preview: '',
  avatar_action: null,
});

describe('composeAgentUpdatePayload', () => {
  it('includes avatar: null when resetting a persistent agent', () => {
    const form = createForm();
    form.avatar_action = 'reset';

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.avatar).toBeNull();
  });

  it('omits avatar when resetting an ephemeral agent', () => {
    const form = createForm();
    form.avatar_action = 'reset';

    const { payload } = composeAgentUpdatePayload(form, String(Constants.EPHEMERAL_AGENT_ID));

    expect(payload.avatar).toBeUndefined();
  });

  it('never adds avatar during upload actions', () => {
    const form = createForm();
    form.avatar_action = 'upload';

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.avatar).toBeUndefined();
  });

  it('passes through visual mode and normalized icon key', () => {
    const form = createForm();
    form.visualMode = 'icon';
    form.iconKey = 'wallet';

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.visualMode).toBe('icon');
    expect(payload.iconKey).toBe('wallet');
  });

  it('preserves conversation starters and advanced response behavior', () => {
    const form = createForm();
    form.conversation_starters = ['Summarize this policy', 'Identify implementation risks'];
    form.end_after_tools = true;
    form.hide_sequential_outputs = true;

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.conversation_starters).toEqual([
      'Summarize this policy',
      'Identify implementation risks',
    ]);
    expect(payload.end_after_tools).toBe(true);
    expect(payload.hide_sequential_outputs).toBe(true);
  });

  it('preserves explicit blank localized fields when updating an existing agent', () => {
    const form = createForm();
    form.name_en = 'Policy advisor';
    form.name_fr = '';
    form.description_en = 'Internal policy assistant';
    form.description_fr = '';

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.name_fr).toBe('');
    expect(payload.description_fr).toBe('');
  });

  it('still omits blank English metadata fields for existing agents', () => {
    const form = createForm();
    form.name = 'Agent';
    form.name_en = '';
    form.description = 'Existing description';
    form.description_en = '';

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.name_en).toBe('Agent');
    expect(payload.description_en).toBeUndefined();
    expect(payload.name).toBe('Agent');
    expect(payload.description).toBe('Existing description');
  });

  it('still omits blank localized fields for ephemeral agents', () => {
    const form = createForm();
    form.name_en = 'Policy advisor';
    form.name_fr = '';
    form.description_en = 'Internal policy assistant';
    form.description_fr = '';

    const { payload } = composeAgentUpdatePayload(form, String(Constants.EPHEMERAL_AGENT_ID));

    expect(payload.name_fr).toBeUndefined();
    expect(payload.description_fr).toBeUndefined();
  });

  it('includes reasoning configuration fields in the payload', () => {
    const form = createForm();
    form.reasoning_effort = ReasoningEffort.unset;
    form.allow_reasoning_effort_override = false;

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.reasoning_effort).toBe('');
    expect(payload.allow_reasoning_effort_override).toBe(false);
  });

  it('normalizes the canonical output-token value for legacy runtime consumers', () => {
    const form = createForm();
    form.model_parameters.max_output_tokens = 4096;
    form.model_parameters.max_tokens = 2048;

    const { payload } = composeAgentUpdatePayload(form, 'agent_123');

    expect(payload.model_parameters).toEqual(
      expect.objectContaining({
        max_output_tokens: 4096,
        max_tokens: 4096,
      }),
    );
  });
});

describe('persistAvatarChanges', () => {
  it('returns false for ephemeral agents', async () => {
    const uploadAvatar = createUploadAvatar();
    const result = await persistAvatarChanges({
      agentId: String(Constants.EPHEMERAL_AGENT_ID),
      visualMode: 'image',
      avatarActionState: 'upload',
      avatarFile: new File(['avatar'], 'avatar.png', { type: 'image/png' }),
      uploadAvatar,
    });

    expect(result).toBe(false);
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('returns false when no upload is pending', async () => {
    const uploadAvatar = createUploadAvatar();
    const result = await persistAvatarChanges({
      agentId: 'agent_123',
      visualMode: 'image',
      avatarActionState: null,
      avatarFile: null,
      uploadAvatar,
    });

    expect(result).toBe(false);
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('returns false when the agent is not in image mode', async () => {
    const uploadAvatar = createUploadAvatar();
    const result = await persistAvatarChanges({
      agentId: 'agent_123',
      visualMode: 'icon',
      avatarActionState: 'upload',
      avatarFile: new File(['avatar'], 'avatar.png', { type: 'image/png' }),
      uploadAvatar,
    });

    expect(result).toBe(false);
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('uploads avatar when all prerequisites are met', async () => {
    const uploadAvatar = createUploadAvatar().mockResolvedValue({} as Agent);
    const file = new File(['avatar'], 'avatar.png', { type: 'image/png' });

    const result = await persistAvatarChanges({
      agentId: 'agent_123',
      visualMode: 'image',
      avatarActionState: 'upload',
      avatarFile: file,
      uploadAvatar,
    });

    expect(result).toBe(true);
    expect(uploadAvatar).toHaveBeenCalledTimes(1);
    const callArgs = uploadAvatar.mock.calls[0][0];
    expect(callArgs.agent_id).toBe('agent_123');
    expect(callArgs.formData).toBeInstanceOf(FormData);
  });
});

describe('isAvatarUploadOnlyDirty', () => {
  it('detects avatar-only dirty state', () => {
    const dirtyFields = {
      visualMode: true,
      avatar_action: true,
      avatar_preview: true,
    } as FieldNamesMarkedBoolean<AgentForm>;

    expect(isAvatarUploadOnlyDirty(dirtyFields)).toBe(true);
  });

  it('ignores agent field when checking dirty state', () => {
    const dirtyFields = {
      agent: { value: true } as any,
      avatar_file: true,
    } as FieldNamesMarkedBoolean<AgentForm>;

    expect(isAvatarUploadOnlyDirty(dirtyFields)).toBe(true);
  });

  it('returns false when other fields are dirty', () => {
    const dirtyFields = {
      name: true,
    } as FieldNamesMarkedBoolean<AgentForm>;

    expect(isAvatarUploadOnlyDirty(dirtyFields)).toBe(false);
  });
});
