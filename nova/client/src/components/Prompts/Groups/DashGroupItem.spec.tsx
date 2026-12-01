import { RecoilRoot } from 'recoil';
import { act, render } from 'test/layout-test-utils';
import type { DeletePromptGroupOptions } from 'librechat-data-provider';
import i18n from '~/locales/i18n';
import store from '~/store';
import DashGroupItem from './DashGroupItem';

const mockAnnouncePolite = jest.fn();
const mockDeleteGroup = jest.fn();

jest.mock('~/Providers', () => ({
  useLiveAnnouncer: () => ({ announcePolite: mockAnnouncePolite }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: jest.requireActual('~/hooks/useLocalize').default,
  useResourcePermissions: () => ({ hasPermission: () => false }),
}));

jest.mock('~/data-provider', () => ({
  ...jest.requireActual('~/data-provider'),
  useDeletePromptGroup: (options?: DeletePromptGroupOptions) => {
    mockDeleteGroup(options);
    return { mutate: jest.fn() };
  },
  useUpdatePromptGroup: () => ({ mutate: jest.fn(), isLoading: false }),
}));

describe('Prompt group deletion announcement', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['en', 'Prompt group "Test group" deleted'],
    ['fr-CA', 'Groupe de requêtes « Test group » supprimé'],
  ])('announces the resource as a group in %s', async (language, message) => {
    await i18n.changeLanguage(language);
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, language)}>
        <DashGroupItem
          group={{ _id: 'group-1', name: 'Test group', author: 'user-1', authorName: 'Test' }}
        />
      </RecoilRoot>,
    );

    act(() => mockDeleteGroup.mock.calls[0][0].onSuccess({}, { id: 'group-1' }));

    expect(mockAnnouncePolite).toHaveBeenCalledWith({ message, isStatus: true });
  });
});
