import React, { useRef, useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CustomMenu, CustomMenuItem } from '../CustomMenu';

const modelButtonLabel = 'Models';

function SearchableComposerMenu() {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [search, setSearch] = useState('');
  return (
    <div onClick={() => textareaRef.current?.focus()}>
      <textarea ref={textareaRef} aria-label="Message" />
      <CustomMenu
        trigger={<button type="button">{modelButtonLabel}</button>}
        combobox={<input placeholder=" " />}
        comboboxLabel="Search models"
        searchValue={search}
        onSearch={setSearch}
      >
        {['GPT-6 Astra', 'GPT-5.6 Sol']
          .filter((model) => model.toLowerCase().includes(search.toLowerCase()))
          .map((model) => (
            <CustomMenuItem key={model} value={model}>
              {model}
            </CustomMenuItem>
          ))}
      </CustomMenu>
    </div>
  );
}

describe('CustomMenu in the composer', () => {
  it('keeps search focus on click, filters models, and restores the trigger on Escape', async () => {
    const user = userEvent.setup();
    render(<SearchableComposerMenu />);
    const trigger = screen.getByRole('button', { name: 'Models' });
    // JSDOM has no layout; Ariakit checks visibility before restoring focus.
    jest.spyOn(trigger, 'offsetWidth', 'get').mockReturnValue(80);
    await user.click(trigger);
    const search = await screen.findByRole('combobox', { name: 'Search models' });
    await user.click(search);
    expect(search).toHaveFocus();
    await user.type(search, 'Astra');
    expect(search).toHaveValue('Astra');
    expect(screen.getByText('GPT-6 Astra')).toBeVisible();
    expect(screen.queryByText('GPT-5.6 Sol')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
