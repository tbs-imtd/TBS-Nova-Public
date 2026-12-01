const AgentBuilderClarification = require('../structured/AgentBuilderClarification');

describe('AgentBuilderClarification', () => {
  it('accepts bounded questions and pauses for the user', async () => {
    const tool = new AgentBuilderClarification();
    const result = JSON.parse(
      await tool._call({
        questions: [
          {
            id: 'purpose',
            question: 'What should the agent mainly do?',
            selection_type: 'single',
            options: [
              { id: 'triage', label: 'Triage requests' },
              {
                id: 'both',
                label: 'Triage and answer questions',
                recommended: true,
              },
            ],
            allow_other: true,
          },
        ],
      }),
    );

    expect(result).toEqual({
      status: 'waiting_for_user',
      question_count: 1,
    });
  });

  it('rejects unbounded clarification payloads', async () => {
    const tool = new AgentBuilderClarification();

    await expect(tool._call({ questions: [] })).rejects.toThrow();
  });
});
