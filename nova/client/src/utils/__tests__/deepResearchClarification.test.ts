import { buildDeepResearchClarificationPayload } from '../deepResearchClarification';

const translations: Record<string, string> = {
  com_ui_deep_research_clarification_prompt_instruction:
    'Use this clarified Deep Research brief to plan searches, choose sources, and write the final cited report.',
  com_ui_deep_research_clarification_prompt_original: 'Original request:',
  com_ui_deep_research_clarification_prompt_answers: 'Clarifications:',
};

const localize = (key: string) => translations[key] ?? key;

describe('deepResearchClarification', () => {
  it('builds a research prompt from model-generated questions and user answers', () => {
    const payload = buildDeepResearchClarificationPayload({
      draft: {
        originalText: 'can you do research on AI safety in the GC.',
        questions: [
          {
            id: 'jurisdiction',
            question: 'Should GC mean Government of Canada?',
            placeholder: 'Example: Yes, Government of Canada.',
            defaultAnswer: 'Yes, GC means Government of Canada.',
          },
          {
            id: 'format',
            question: 'What should the final report look like?',
            defaultAnswer: 'Produce a concise cited briefing note.',
          },
        ],
      },
      answersById: {
        jurisdiction: 'Yes, Government of Canada.',
      },
      localize,
    });

    expect(payload.originalQuery).toBe('can you do research on AI safety in the GC.');
    expect(payload.defaultsApplied).toBe(false);
    expect(payload.refinedPrompt).toContain('Original request: can you do research');
    expect(payload.refinedPrompt).toContain('Should GC mean Government of Canada?');
    expect(payload.refinedPrompt).not.toContain('Produce a concise cited briefing note.');
    expect(payload.answers).toEqual([
      {
        id: 'jurisdiction',
        question: 'Should GC mean Government of Canada?',
        answer: 'Yes, Government of Canada.',
        defaulted: false,
      },
    ]);
  });

  it('uses suggested answers only when explicitly requested', () => {
    const payload = buildDeepResearchClarificationPayload({
      draft: {
        originalText: 'can you do research on AI safety in the GC.',
        questions: [
          {
            id: 'jurisdiction',
            question: 'Should GC mean Government of Canada?',
            defaultAnswer: 'Yes, GC means Government of Canada.',
          },
          {
            id: 'format',
            question: 'What should the final report look like?',
            defaultAnswer: 'Produce a concise cited briefing note.',
          },
        ],
      },
      answersById: {
        jurisdiction: 'Yes, Government of Canada.',
      },
      localize,
      forceDefaults: true,
    });

    expect(payload.defaultsApplied).toBe(true);
    expect(payload.answers).toEqual([
      {
        id: 'jurisdiction',
        question: 'Should GC mean Government of Canada?',
        answer: 'Yes, Government of Canada.',
        defaulted: false,
      },
      {
        id: 'format',
        question: 'What should the final report look like?',
        answer: 'Produce a concise cited briefing note.',
        defaulted: true,
      },
    ]);
  });

  it('does not invent defaults for unanswered questions without model defaults', () => {
    const payload = buildDeepResearchClarificationPayload({
      draft: {
        originalText: 'research public AI safety guidance',
        questions: [
          {
            id: 'scope',
            question: 'Which organization should the research prioritize?',
          },
        ],
      },
      answersById: {},
      localize,
      forceDefaults: true,
    });

    expect(payload.defaultsApplied).toBe(false);
    expect(payload.answers).toEqual([]);
    expect(payload.refinedPrompt).toContain('Original request: research public AI safety guidance');
  });
});
