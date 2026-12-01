import { render, screen } from '@testing-library/react';
import { EModelEndpoint } from 'librechat-data-provider';

import { icons } from './Icons';

describe('AgentAvatar', () => {
  it('inverts the official Nova star in dark mode', () => {
    const AgentAvatar = icons[EModelEndpoint.agents];
    expect(AgentAvatar).toBeDefined();

    if (!AgentAvatar) {
      return;
    }

    render(
      <AgentAvatar avatar="/assets/tbs-nova_star.svg" agentName="TBS Nova" context="landing" />,
    );

    expect(screen.getByRole('img', { name: 'TBS Nova' })).toHaveClass(
      'dark:brightness-0',
      'dark:invert',
    );
  });
});
