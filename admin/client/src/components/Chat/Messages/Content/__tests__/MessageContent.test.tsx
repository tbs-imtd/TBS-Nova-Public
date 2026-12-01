import { getDisplayThinkingContent, parseThinkingContent } from '../MessageContent';

describe('parseThinkingContent', () => {
  it('extracts a completed thinking block and preserves surrounding content', () => {
    expect(parseThinkingContent('Intro\n:::thinking\nPlan\n:::\nFinal')).toEqual({
      thinkingContent: 'Plan',
      regularContent: 'Intro\n\nFinal',
    });
  });

  it('treats an open thinking block as streaming thinking content', () => {
    expect(parseThinkingContent('Intro\n:::thinking\nPlan in progress')).toEqual({
      thinkingContent: 'Plan in progress',
      regularContent: 'Intro',
    });
  });

  it('returns plain content when no thinking block marker exists', () => {
    expect(parseThinkingContent('Final answer')).toEqual({
      thinkingContent: '',
      regularContent: 'Final answer',
    });
  });
});

describe('getDisplayThinkingContent', () => {
  const text = 'Intro\n:::thinking\nPlan in progress';

  it('parses legacy thinking markers for assistant messages', () => {
    expect(getDisplayThinkingContent({ text, isCreatedByUser: false })).toEqual({
      thinkingContent: 'Plan in progress',
      regularContent: 'Intro',
    });
  });

  it('leaves legacy thinking markers literal for user messages', () => {
    expect(getDisplayThinkingContent({ text, isCreatedByUser: true })).toEqual({
      thinkingContent: '',
      regularContent: text,
    });
  });
});
