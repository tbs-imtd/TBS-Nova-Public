/**
 * @jest-environment jsdom
 */
import React from 'react';
import { describe, expect, it } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import { getDefaultAgentFormValues } from '~/utils';
import type { AgentForm } from '~/common';
import { useConfigExtractor } from '../ChatCreator/useConfigExtractor';

type ExtractorMessage = {
  role: 'user' | 'assistant';
  content: string;
};

function ExtractorHarness({ messages }: { messages: ExtractorMessage[] }) {
  const methods = useForm<AgentForm>({
    defaultValues: getDefaultAgentFormValues(),
  });

  return (
    <FormProvider {...methods}>
      <ExtractorProbe messages={messages} />
      <FormSnapshot />
    </FormProvider>
  );
}

function ExtractorProbe({ messages }: { messages: ExtractorMessage[] }) {
  useConfigExtractor(messages);
  return null;
}

function FormSnapshot() {
  const { watch } = useFormContext<AgentForm>();
  const values = watch();

  return <pre data-testid="form-values">{JSON.stringify(values)}</pre>;
}

describe('useConfigExtractor', () => {
  it('maps extracted JSON config into the agent form fields', async () => {
    render(
      <ExtractorHarness
        messages={[
          {
            role: 'assistant',
            content: `Here is the draft:

\`\`\`json
{
  "name": "Policy Helper",
  "description": "Summarizes TBS policy documents.",
  "instructions": "Answer questions using plain language.",
  "category": "general",
  "execute_code": false,
  "web_search": true
}
\`\`\``,
          },
        ]}
      />,
    );

    await waitFor(() => {
      const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;

      expect(values.name).toBe('Policy Helper');
      expect(values.name_en).toBe('Policy Helper');
      expect(values.description).toBe('Summarizes TBS policy documents.');
      expect(values.description_en).toBe('Summarizes TBS policy documents.');
      expect(values.instructions).toBe('Answer questions using plain language.');
      expect(values.web_search).toBe(true);
    });
  });

  it('applies localized fields without overwriting the runtime provider or model', async () => {
    render(
      <ExtractorHarness
        messages={[
          {
            role: 'assistant',
            content: `\`\`\`json
{
  "name_en": "Policy Helper",
  "name_fr": "Assistant politiques",
  "description_en": "English description",
  "description_fr": "Description francaise",
  "provider": "azureOpenAI",
  "model": "gpt-5.4"
}
\`\`\``,
          },
        ]}
      />,
    );

    await waitFor(() => {
      const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;

      expect(values.name_en).toBe('Policy Helper');
      expect(values.name_fr).toBe('Assistant politiques');
      expect(values.description_en).toBe('English description');
      expect(values.description_fr).toBe('Description francaise');
      expect(values.provider).toEqual({ label: '', value: '' });
      expect(values.model).toBe('');
    });
  });

  it('maps skills and subagents from extracted JSON config', async () => {
    render(
      <ExtractorHarness
        messages={[
          {
            role: 'assistant',
            content: `\`\`\`json
{
  "skills_enabled": true,
  "skills": ["skill_policy", "skill_research"],
  "tools": ["web_search", { "name": "ignored" }, "file_search"],
  "subagents": {
    "enabled": true,
    "allowSelf": false,
    "agent_ids": ["agent_researcher", "agent_critic"]
  }
}
\`\`\``,
          },
        ]}
      />,
    );

    await waitFor(() => {
      const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;

      expect(values.skills_enabled).toBe(true);
      expect(values.skills).toEqual(['skill_policy', 'skill_research']);
      expect(values.tools).toEqual(['web_search', 'file_search']);
      expect(values.subagents).toEqual({
        enabled: true,
        allowSelf: false,
        agent_ids: ['agent_researcher', 'agent_critic'],
      });
    });
  });
});
