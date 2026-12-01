import { render, screen } from '@testing-library/react';
import AdditionalToolsComingSoon from './AdditionalToolsComingSoon';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) =>
    ({
      com_agents_builder_additional_tools_title: 'Additional tools',
      com_agents_builder_coming_soon: 'Coming soon',
      com_agents_builder_additional_tools_desc:
        'Governed integrations will appear here when they are available in Nova.',
    })[key] ?? key,
}));

describe('AdditionalToolsComingSoon', () => {
  it('shows one neutral non-interactive governed tools state', () => {
    render(<AdditionalToolsComingSoon />);

    expect(screen.getByText('Additional tools')).toBeInTheDocument();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
    expect(
      screen.getByText('Governed integrations will appear here when they are available in Nova.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
