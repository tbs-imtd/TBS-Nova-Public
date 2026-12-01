import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExtendedFile } from '~/common';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import ModelImageInputNotice from '../ModelImageInputNotice';

let mockLocale: typeof en = en;
const mockDeleteFile = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en, values?: Record<string, string | number>) =>
    mockLocale[key].replace(/{{(\w+)}}/g, (_match: string, name: string) =>
      String(values?.[name] ?? ''),
    ),
}));
jest.mock('~/data-provider', () => ({
  useDeleteFilesMutation: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('~/hooks/Files', () => ({
  useFileDeletion: () => ({ deleteFile: mockDeleteFile }),
}));

const image = { file_id: 'img-1', type: 'image/png', progress: 1 } as ExtendedFile;

beforeEach(() => {
  jest.clearAllMocks();
});

it.each([en, fr])('removes blocked images by keyboard and returns focus', async (locale) => {
  mockLocale = locale;
  const user = userEvent.setup();
  const setFiles = jest.fn();
  const onImagesRemoved = jest.fn();
  render(
    <ModelImageInputNotice
      pendingImages={[image]}
      hasHistoryImages={false}
      setFiles={setFiles}
      onImagesRemoved={onImagesRemoved}
    />,
  );

  expect(screen.getByRole('status')).toHaveTextContent(
    locale.com_ui_model_image_input_unsupported_pending,
  );
  const remove = screen.getByRole('button', {
    name: locale.com_ui_remove_images.replace('{{0}}', '1'),
  });
  await user.tab();
  expect(remove).toHaveFocus();
  await user.keyboard('{Enter}');

  expect(mockDeleteFile).toHaveBeenCalledWith({ file: image, setFiles });
  expect(onImagesRemoved).toHaveBeenCalledTimes(1);
});

it.each([en, fr])('explains earlier images without offering removal', (locale) => {
  mockLocale = locale;
  render(
    <ModelImageInputNotice
      pendingImages={[]}
      hasHistoryImages={true}
      setFiles={jest.fn()}
      onImagesRemoved={jest.fn()}
    />,
  );

  expect(screen.getByRole('status')).toHaveTextContent(
    locale.com_ui_model_image_input_unsupported_history,
  );
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('keeps an empty live region mounted while send is allowed', () => {
  render(
    <ModelImageInputNotice
      pendingImages={[]}
      hasHistoryImages={false}
      setFiles={jest.fn()}
      onImagesRemoved={jest.fn()}
    />,
  );

  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(screen.queryByTestId('model-image-input-notice')).not.toBeInTheDocument();
});
