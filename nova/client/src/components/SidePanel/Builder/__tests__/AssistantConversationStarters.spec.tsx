/**
 * @jest-environment jsdom
 */
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import AssistantConversationStarters from '../AssistantConversationStarters';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string | number>) => {
    if (key !== 'com_assistants_starters_capacity') {
      return key;
    }
    return `${values?.[0]} of ${values?.[1]} conversation starters added`;
  },
}));

function ConversationStartersHarness() {
  const [starters, setStarters] = useState([
    'Starter one',
    'Starter two',
    'Starter three',
    'Starter four',
  ]);

  return (
    <AssistantConversationStarters
      field={{ value: starters, onChange: setStarters }}
      inputClass="starter-input"
      labelClass="starter-label"
    />
  );
}

describe('AssistantConversationStarters', () => {
  it('replaces the unusable add field with a capacity message at the limit', () => {
    render(<ConversationStartersHarness />);

    expect(screen.getByRole('status')).toHaveTextContent('4 of 4 conversation starters added');
    expect(
      screen.queryByPlaceholderText('com_assistants_conversation_starters_placeholder'),
    ).not.toBeInTheDocument();
  });

  it('restores the add field as soon as a starter is removed', () => {
    render(<ConversationStartersHarness />);

    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_delete' })[0]);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('com_assistants_conversation_starters_placeholder'),
    ).toBeInTheDocument();
  });
});
