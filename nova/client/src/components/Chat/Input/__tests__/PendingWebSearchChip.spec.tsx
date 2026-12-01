import React from 'react';
import { RecoilRoot, MutableSnapshot } from 'recoil';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

import PendingWebSearchChip from '../PendingWebSearchChip';
import store from '~/store';

const CONVO_ID = 'convo-1';

const renderChip = (isPending: boolean) => {
  const initializeState = (snapshot: MutableSnapshot) => {
    snapshot.set(store.pendingWebSearchByConvoId(CONVO_ID), isPending);
  };
  return render(
    <RecoilRoot initializeState={initializeState}>
      <PendingWebSearchChip conversationId={CONVO_ID} />
    </RecoilRoot>,
  );
};

describe('PendingWebSearchChip', () => {
  it('renders only when Web Search is requested for the next turn', () => {
    expect(renderChip(false).container.firstChild).toBeNull();
    renderChip(true);
    expect(screen.getByText('com_ui_web_search')).toBeInTheDocument();
  });

  it('removes the pending request with an accessible button', async () => {
    const user = userEvent.setup();
    const { container } = renderChip(true);

    await user.click(screen.getByRole('button', { name: 'com_ui_remove_web_search' }));

    expect(container.firstChild).toBeNull();
  });
});
