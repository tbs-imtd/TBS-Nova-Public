import type { TConversation } from 'librechat-data-provider';
import { renderHook, waitFor } from '@testing-library/react';
import { Constants, LocalStorageKeys } from 'librechat-data-provider';

import { useAutoSave } from './useAutoSave';

type ConversationUpdateArg =
  | TConversation
  | ((currVal: TConversation | null) => TConversation | null)
  | null;

const resolveConversationUpdate = (
  update: ConversationUpdateArg,
  current: TConversation,
): TConversation | null => (typeof update === 'function' ? update(current) : update);

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useRecoilValue: jest.fn(),
}));

jest.mock('~/Providers', () => ({
  useChatFormContext: jest.fn(),
}));

jest.mock('~/data-provider', () => ({
  useGetFiles: jest.fn(() => ({ data: [] })),
}));

jest.mock('~/store', () => ({
  saveDrafts: { key: 'saveDrafts' },
}));

describe('useAutoSave classification restore', () => {
  const mockSetValue = jest.fn();
  const mockSetFiles = jest.fn();
  const mockSetConversation = jest.fn();
  const textAreaRef: { current: HTMLTextAreaElement } = {
    current: document.createElement('textarea'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    textAreaRef.current.value = '';

    const { useRecoilValue } = jest.requireMock('recoil');
    useRecoilValue.mockReturnValue(true);

    const { useChatFormContext } = jest.requireMock('~/Providers');
    useChatFormContext.mockReturnValue({
      setValue: mockSetValue,
    });
  });

  it('keeps an existing Protected B conversation protected when restoring an unclassified draft', async () => {
    const conversation = {
      conversationId: 'convo-1',
      classificationMode: 'protected_b',
      classification: 'unclassified',
      dataClassification: 'protected_b',
    } as TConversation;

    localStorage.setItem(`${LocalStorageKeys.CLASSIFICATION_DRAFT}convo-1`, 'unclassified');

    renderHook(() =>
      useAutoSave({
        files: new Map(),
        setFiles: mockSetFiles,
        conversation,
        setConversation: mockSetConversation,
        conversationId: conversation.conversationId,
        textAreaRef,
      }),
    );

    await waitFor(() => expect(mockSetConversation).toHaveBeenCalled());

    const [update] = mockSetConversation.mock.calls[0] as [ConversationUpdateArg];
    expect(resolveConversationUpdate(update, conversation)).toEqual(
      expect.objectContaining({
        classificationMode: 'protected_b',
        classification: 'protected_b',
        dataClassification: 'protected_b',
      }),
    );
  });

  it('does not promote an explicitly unclassified conversation from a stale Protected B draft', async () => {
    const conversation = {
      conversationId: 'convo-2',
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    } as TConversation;

    localStorage.setItem(`${LocalStorageKeys.CLASSIFICATION_DRAFT}convo-2`, 'protected_b');

    renderHook(() =>
      useAutoSave({
        files: new Map(),
        setFiles: mockSetFiles,
        conversation,
        setConversation: mockSetConversation,
        conversationId: conversation.conversationId,
        textAreaRef,
      }),
    );

    await waitFor(() => expect(mockSetFiles).toHaveBeenCalled());
    expect(mockSetConversation).not.toHaveBeenCalled();
  });

  it('does not promote a pending Protected B selection while restoring drafts', async () => {
    const conversation = {
      conversationId: 'convo-3',
      classificationMode: 'protected_b',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    } as TConversation;

    localStorage.setItem(`${LocalStorageKeys.CLASSIFICATION_DRAFT}convo-3`, 'unclassified');

    renderHook(() =>
      useAutoSave({
        files: new Map(),
        setFiles: mockSetFiles,
        conversation,
        setConversation: mockSetConversation,
        conversationId: conversation.conversationId,
        textAreaRef,
      }),
    );

    await waitFor(() => expect(mockSetFiles).toHaveBeenCalled());
    expect(mockSetConversation).not.toHaveBeenCalled();
  });

  it('clears the prompt when switching to a conversation without a saved draft', async () => {
    const conversation = {
      conversationId: 'convo-4',
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    } as TConversation;

    textAreaRef.current.value = 'stale text';

    renderHook(() =>
      useAutoSave({
        files: new Map(),
        setFiles: mockSetFiles,
        conversation,
        setConversation: mockSetConversation,
        conversationId: conversation.conversationId,
        textAreaRef,
      }),
    );

    await waitFor(() => expect(mockSetFiles).toHaveBeenCalled());
    expect(mockSetValue).toHaveBeenCalledWith(
      'text',
      '',
      expect.objectContaining({
        shouldDirty: false,
        shouldTouch: false,
        shouldValidate: false,
      }),
    );
    expect(textAreaRef.current.value).toBe('');
  });

  it('always clears stored drafts when opening a new chat', async () => {
    const conversation = {
      conversationId: Constants.NEW_CONVO as string,
      classificationMode: 'auto',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    } as TConversation;

    localStorage.setItem(`${LocalStorageKeys.TEXT_DRAFT}${Constants.NEW_CONVO}`, 'c2F2ZWQ=');
    localStorage.setItem(`${LocalStorageKeys.FILES_DRAFT}${Constants.NEW_CONVO}`, '["file-1"]');
    localStorage.setItem(
      `${LocalStorageKeys.CLASSIFICATION_DRAFT}${Constants.NEW_CONVO}`,
      'protected_b',
    );
    textAreaRef.current.value = 'stale new chat text';

    renderHook(() =>
      useAutoSave({
        files: new Map(),
        setFiles: mockSetFiles,
        conversation,
        setConversation: mockSetConversation,
        conversationId: conversation.conversationId,
        textAreaRef,
      }),
    );

    await waitFor(() => expect(mockSetFiles).toHaveBeenCalled());
    expect(localStorage.getItem(`${LocalStorageKeys.TEXT_DRAFT}${Constants.NEW_CONVO}`)).toBeNull();
    expect(
      localStorage.getItem(`${LocalStorageKeys.FILES_DRAFT}${Constants.NEW_CONVO}`),
    ).toBeNull();
    expect(
      localStorage.getItem(`${LocalStorageKeys.CLASSIFICATION_DRAFT}${Constants.NEW_CONVO}`),
    ).toBeNull();
    expect(mockSetValue).toHaveBeenCalledWith(
      'text',
      '',
      expect.objectContaining({
        shouldDirty: false,
        shouldTouch: false,
        shouldValidate: false,
      }),
    );
    expect(textAreaRef.current.value).toBe('');
  });
});
