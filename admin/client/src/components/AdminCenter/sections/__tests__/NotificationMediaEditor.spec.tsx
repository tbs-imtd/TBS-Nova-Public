import React, { useState } from 'react';
import { AxiosError, AxiosHeaders } from 'axios';
import { fireEvent, render, screen } from '@testing-library/react';
import type { NotificationMedia, NotificationMediaFile } from 'librechat-data-provider';
import NotificationMediaEditor from '../NotificationMediaEditor';
import mockTranslations from '~/locales/en/translation.json';

const id = '650000000000000000000001';
const mediaId = 'f324acdb-96f5-4abc-8c98-e20e8a48be21';
const file: NotificationMediaFile = {
  id: '0a0d6218-5cf6-4d93-b048-ae2ca4318502',
  kind: 'image',
  mimeType: 'image/png',
  bytes: 100,
};
const mockUpload = jest.fn();
const mockDiscard = jest.fn();
const mockInsert = jest.fn();
jest.mock('~/data-provider', () => ({
  useUploadNotificationMediaMutation: () => ({ mutate: mockUpload, isLoading: false }),
  useDeleteNotificationMediaMutation: () => ({ mutate: mockDiscard, isLoading: false }),
  useNotificationMediaSession: () => ({ isSuccess: true, isLoading: false, refetch: jest.fn() }),
}));
jest.mock('@librechat/client', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Label: (props: React.LabelHTMLAttributes<HTMLLabelElement>) => <label {...props} />,
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));
jest.mock('~/hooks', () => ({
  useLocalize:
    () => (key: keyof typeof mockTranslations, options?: { language?: string; number?: number }) =>
      mockTranslations[key]
        .replace('{{language}}', options?.language ?? '')
        .replace('{{number}}', String(options?.number ?? '')),
}));
jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <p>{content}</p>,
}));

function Editor() {
  const [media, setMedia] = useState<NotificationMedia[]>([{ id: mediaId, kind: 'image' }]);
  const [files, setFiles] = useState<NotificationMediaFile[]>([]);
  return (
    <NotificationMediaEditor
      id={id}
      media={media}
      files={files}
      allowDiscard
      bodyEn={`[[nova-media:${mediaId}]]`}
      bodyFr={`[[nova-media:${mediaId}]]`}
      onChange={(update) => setMedia(update)}
      onFile={(uploaded) => setFiles((current) => [...current, uploaded])}
      onInsert={mockInsert}
      onRemove={(removed) => setMedia((current) => current.filter((item) => item.id !== removed))}
      onDiscard={(removed) => setFiles((current) => current.filter((item) => item.id !== removed))}
    />
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpload.mockImplementation(
    (_input, callbacks: { onSuccess: (result: { file: NotificationMediaFile }) => void }) =>
      callbacks.onSuccess({ file }),
  );
  mockDiscard.mockImplementation((_input, callbacks: { onSuccess: () => void }) =>
    callbacks.onSuccess(),
  );
});

it('uploads a shared image, edits bilingual descriptions, previews both and inserts it', () => {
  render(<Editor />);
  fireEvent.change(screen.getByLabelText('English media file'), {
    target: { files: [new File(['fixture'], 'demo.png', { type: 'image/png' })] },
  });
  fireEvent.change(screen.getByLabelText('English description'), {
    target: { value: 'English screenshot' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: mockTranslations.com_ui_notification_media_reuse }),
  );
  fireEvent.change(screen.getByLabelText('French description'), {
    target: { value: 'Capture française' },
  });
  expect(screen.getByRole('img', { name: 'English screenshot' })).toHaveAttribute(
    'src',
    expect.stringContaining('/preview/'),
  );
  expect(screen.getByRole('img', { name: 'Capture française' })).toHaveAttribute(
    'src',
    expect.stringContaining(file.id),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Insert into French text' }));
  expect(mockInsert).toHaveBeenCalledWith(mediaId, 'fr');
  fireEvent.click(
    screen.getByRole('button', { name: mockTranslations.com_ui_notification_media_remove }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: mockTranslations.com_ui_notification_media_discard }),
  );
  expect(
    screen.queryByText(mockTranslations.com_ui_notification_media_unused),
  ).not.toBeInTheDocument();
});

it('announces an oversized-file refusal without starting an upload', () => {
  render(<Editor />);
  const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', {
    type: 'image/png',
  });
  fireEvent.change(screen.getByLabelText('English media file'), { target: { files: [oversized] } });
  expect(mockUpload).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    mockTranslations.com_ui_notification_media_upload_error,
  );
});

it('announces storage unavailability separately from file validation', () => {
  const failure = new AxiosError('private storage details');
  failure.response = {
    status: 503,
    statusText: 'Service Unavailable',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error_code: 'MEDIA_UNAVAILABLE', message: 'private storage details' },
  };
  mockUpload.mockImplementation((_input, callbacks: { onError: (error: AxiosError) => void }) =>
    callbacks.onError(failure),
  );
  render(<Editor />);
  fireEvent.change(screen.getByLabelText('English media file'), {
    target: { files: [new File(['fixture'], 'demo.png', { type: 'image/png' })] },
  });
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Media storage is unavailable. Try again later or ask an administrator to check storage access.',
  );
  expect(screen.getByRole('alert')).not.toHaveTextContent('format');
  expect(screen.getByRole('alert')).not.toHaveTextContent('private storage details');
});
