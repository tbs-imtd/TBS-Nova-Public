import React from 'react';
import { RecoilRoot, useRecoilValue } from 'recoil';
import { render, screen, waitFor } from '@testing-library/react';
import DeepResearchScope from '../DeepResearchScope';
import store from '~/store';

jest.mock('~/Providers', () => ({
  useChatContext: () => ({
    files: new Map(),
    conversation: {
      spec: 'tbs-nova-sol',
      classificationMode: 'unclassified',
      dataClassification: 'unclassified',
    },
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: {
      deepResearch: { enabled: true },
      modelSpecs: {
        list: [
          {
            name: 'tbs-nova-sol',
            label: 'TBS Nova · Sol',
            preset: { endpoint: 'agents', agent_id: 'nova-sol' },
            deepResearch: false,
          },
        ],
      },
    },
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function DeepResearchState() {
  const enabled = useRecoilValue(store.deepResearch);
  return <output data-testid="deep-research-state">{String(enabled)}</output>;
}

describe('DeepResearchScope', () => {
  it('clears stale enabled state when switching to a Nova spec that excludes Deep Research', async () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.deepResearch, true)}>
        <DeepResearchScope />
        <DeepResearchState />
      </RecoilRoot>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('deep-research-state')).toHaveTextContent('false');
    });
    expect(screen.queryByText('com_ui_deep_research')).not.toBeInTheDocument();
  });
});
