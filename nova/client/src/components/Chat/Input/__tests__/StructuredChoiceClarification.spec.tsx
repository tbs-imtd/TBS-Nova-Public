import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StructuredChoiceClarification from '../StructuredChoiceClarification';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const questions = [
  {
    id: 'purpose',
    question: 'What should the agent mainly do?',
    selection_type: 'single' as const,
    options: [
      { id: 'triage', label: 'Triage requests' },
      { id: 'both', label: 'Triage and answer questions', recommended: true },
    ],
    allow_other: true,
  },
  {
    id: 'audience',
    question: 'Who will use the agent?',
    selection_type: 'single' as const,
    options: [
      { id: 'team', label: 'One internal team', recommended: true },
      { id: 'organization', label: 'The whole organization' },
    ],
    allow_other: true,
  },
];

describe('StructuredChoiceClarification', () => {
  it('submits one readable answer for every question', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    render(<StructuredChoiceClarification questions={questions} onSubmit={onSubmit} />);

    const continueButton = screen.getByRole('button', {
      name: 'com_agents_builder_clarification_continue',
    });
    expect(continueButton).toBeDisabled();

    await user.click(screen.getByRole('radio', { name: /Triage and answer questions/ }));
    await user.click(screen.getByRole('radio', { name: /One internal team/ }));
    expect(continueButton).toBeEnabled();
    await user.click(continueButton);

    expect(onSubmit).toHaveBeenCalledWith([
      {
        questionId: 'purpose',
        question: 'What should the agent mainly do?',
        values: ['Triage and answer questions'],
      },
      {
        questionId: 'audience',
        question: 'Who will use the agent?',
        values: ['One internal team'],
      },
    ]);
  });

  it('supports a free-text answer without trapping the user in generated choices', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    render(<StructuredChoiceClarification questions={[questions[0]]} onSubmit={onSubmit} />);

    await user.type(
      screen.getByPlaceholderText('com_agents_builder_clarification_other'),
      'Route urgent incidents only',
    );
    await user.click(
      screen.getByRole('button', {
        name: 'com_agents_builder_clarification_continue',
      }),
    );

    expect(onSubmit).toHaveBeenCalledWith([
      {
        questionId: 'purpose',
        question: 'What should the agent mainly do?',
        values: ['Route urgent incidents only'],
      },
    ]);
  });
});
