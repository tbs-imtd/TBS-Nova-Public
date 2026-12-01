import { renderHook, act, waitFor } from '@testing-library/react';
import {
  Constants,
  DynamicQueryKeys,
  EModelEndpoint,
  EToolResources,
  InteractionMode,
  getEndpointFileConfig,
} from 'librechat-data-provider';

beforeAll(() => {
  global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
  global.URL.revokeObjectURL = jest.fn();
});

const mockInvalidateQueries = jest.fn();
const mockShowToast = jest.fn();
const mockSetFilesLoading = jest.fn();
const mockMutate = jest.fn();
const mockSetConversation = jest.fn();
let latestUploadOptions: Record<string, (...args: unknown[]) => void> | undefined;

let mockConversation: Record<string, string | null | undefined> = {};
let mockIsTemporary = false;
let mockSupportsVision: boolean | undefined;
let mockAddedConversation: Record<string, string> | null = null;
let mockAddedSupportsVision: boolean | undefined;

jest.mock('~/Providers/AddedChatContext', () => ({
  useAddedChatContext: () => ({ conversation: mockAddedConversation }),
}));

jest.mock('~/Providers/ChatContext', () => ({
  useChatContext: jest.fn(() => ({
    files: new Map(),
    setFiles: jest.fn(),
    setFilesLoading: mockSetFilesLoading,
    conversation: mockConversation,
    setConversation: mockSetConversation,
  })),
}));

jest.mock('@librechat/client', () => ({
  useToastContext: jest.fn(() => ({
    showToast: mockShowToast,
  })),
}));

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useSetRecoilState: jest.fn(() => jest.fn()),
  useRecoilValue: jest.fn(() => mockIsTemporary),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: { isTemporary: { key: 'isTemporary' } },
  ephemeralAgentByConvoId: jest.fn(() => ({ key: 'mock' })),
}));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: jest.fn(() => ({
    getQueryData: jest.fn(),
    invalidateQueries: mockInvalidateQueries,
    refetchQueries: jest.fn(),
  })),
}));

jest.mock('~/data-provider', () => ({
  useGetFileConfig: jest.fn(() => ({ data: null })),
  useUploadFileMutation: jest.fn((opts: Record<string, (...args: unknown[]) => void>) => {
    latestUploadOptions = opts;
    return {
      mutate: mockMutate,
    };
  }),
}));

jest.mock('~/hooks/useLocalize', () => {
  const translations: Record<string, string> = {
    com_error_files_classification_blocked:
      'This file was rejected because its detected classification is above Protected B.',
    com_error_files_classification_required:
      'Microsoft Office documents must be classified before upload.',
    com_error_files_classification_unresolved:
      'This file was rejected because its classification metadata could not be validated for upload.',
    com_error_files_classification_protected_b_disabled:
      'This protected document cannot be uploaded because Protected B uploads are currently disabled.',
    com_error_files_classification_context_not_allowed:
      'This file cannot be uploaded to the selected destination because Protected B uploads require an approved Protected B agent context.',
    com_error_files_classification_detected: 'Detected classification: {{0}}.',
    com_error_files_classification_source: 'Trusted source: {{0}} = "{{1}}".',
    com_ui_document_classification_protected_a: 'Protected A',
    com_ui_classification_protected_b: 'Protected B',
    com_ui_document_classification_secret: 'Secret',
  };
  const localize = jest.fn((key: string, values?: Record<string, string>) => {
    const template = translations[key] ?? key;
    if (!values) {
      return template;
    }

    return Object.entries(values).reduce(
      (message, [placeholder, value]) => message.replace(`{{${placeholder}}}`, value),
      template,
    );
  });
  const fn = jest.fn(() => localize) as jest.Mock & {
    TranslationKeys: Record<string, never>;
  };
  fn.TranslationKeys = {};
  return { __esModule: true, default: fn, TranslationKeys: {} };
});

jest.mock('../useModelVisionSupport', () => ({
  __esModule: true,
  default: jest.fn((conversation?: object | null) =>
    mockAddedConversation != null && conversation === mockAddedConversation
      ? mockAddedSupportsVision
      : mockSupportsVision,
  ),
}));

jest.mock('../useDelayedUploadToast', () => ({
  useDelayedUploadToast: jest.fn(() => ({
    startUploadTimer: jest.fn(),
    clearUploadTimer: jest.fn(),
  })),
}));

jest.mock('~/utils/heicConverter', () => ({
  processFileForUpload: jest.fn(async (file: File) => file),
}));

jest.mock('../useClientResize', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    resizeImageIfNeeded: jest.fn(async (file: File) => ({ file, resized: false })),
  })),
}));

jest.mock('../useUpdateFiles', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    addFile: jest.fn(),
    replaceFile: jest.fn(),
    updateFileById: jest.fn(),
    deleteFileById: jest.fn(),
  })),
}));

jest.mock('~/utils', () => ({
  logger: { log: jest.fn() },
  validateFiles: jest.fn(() => true),
  cachePreview: jest.fn(),
  getCachedPreview: jest.fn(() => undefined),
  isAutomaticAttachmentRouting: jest.fn(
    (routing) => typeof routing === 'object' && routing !== null && 'interactionMode' in routing,
  ),
  getAutomaticAttachmentResource: jest.fn((file, routing) => {
    if (routing.interactionMode === 'work') {
      return routing.dataAnalysisAvailable ? 'execute_code' : undefined;
    }
    if (file.type.startsWith('image/')) {
      return undefined;
    }
    return routing.fileSearchAvailable ? 'file_search' : undefined;
  }),
}));

const mockValidateFiles = jest.requireMock('~/utils').validateFiles;

describe('useFileHandling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    mockConversation = {};
    latestUploadOptions = undefined;
    mockIsTemporary = false;
    mockSupportsVision = undefined;
    mockAddedConversation = null;
    mockAddedSupportsVision = undefined;
  });

  const loadHook = async () => (await import('../useFileHandling')).default;

  it('refreshes measured agent files when budget admission rejects an upload', async () => {
    const useFileHandling = await loadHook();
    renderHook(() => useFileHandling({ additionalMetadata: { agent_id: 'shared-agent' } }));
    const body = new FormData();
    body.append('agent_id', 'shared-agent');
    body.append('file_id', 'rejected-file');
    act(() => {
      latestUploadOptions?.onError?.(
        { response: { data: { code: 'upload_agent_context_over_budget', limitTokens: 100 } } },
        body,
      );
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith(DynamicQueryKeys.agentFiles('shared-agent'));
  });

  /* Picker, drag-and-drop, paste and SharePoint all upload through `handleFiles`. */
  describe('model image input', () => {
    const chatConversation = {
      conversationId: 'convo-1',
      endpoint: EModelEndpoint.azureOpenAI,
      spec: 'cohere-command-a',
    };
    const chatRouting = {
      interactionMode: InteractionMode.chat,
      fileSearchAvailable: false,
      dataAnalysisAvailable: false,
    };
    const documentFile = () => new File(['document'], 'brief.pdf', { type: 'application/pdf' });
    const imageFile = () => new File(['image'], 'photo.png', { type: 'image/png' });
    const validatedNames = () =>
      (mockValidateFiles.mock.calls[0][0].fileList as File[]).map((file) => file.name);

    it('refuses images for a text-only model before upload and keeps documents', async () => {
      mockConversation = chatConversation;
      mockSupportsVision = false;

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      await act(async () => {
        await result.current.handleFiles([documentFile(), imageFile()], chatRouting);
      });

      expect(validatedNames()).toEqual(['brief.pdf']);
      expect(mockMutate).toHaveBeenCalledTimes(1);
      expect((mockMutate.mock.calls[0][0] as FormData).get('file_id')).toBeTruthy();
      await waitFor(() =>
        expect(mockShowToast).toHaveBeenCalledWith(
          expect.objectContaining({
            message: 'com_error_files_model_image_unsupported',
            status: 'error',
          }),
        ),
      );
    });

    it('refuses images when a side-by-side model cannot read them', async () => {
      mockConversation = chatConversation;
      mockSupportsVision = true;
      mockAddedConversation = { endpoint: 'azureOpenAI', model: 'cohere-command-a' };
      mockAddedSupportsVision = false;
      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());
      await act(async () => {
        await result.current.handleFiles([imageFile()], chatRouting);
      });
      expect(mockMutate).not.toHaveBeenCalled();
      await waitFor(() => expect(mockShowToast).toHaveBeenCalled());
    });

    it('stops without uploading when every file is an unsupported image', async () => {
      mockConversation = chatConversation;
      mockSupportsVision = false;

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      await act(async () => {
        await result.current.handleFiles([imageFile()], chatRouting);
      });

      expect(mockValidateFiles).not.toHaveBeenCalled();
      expect(mockMutate).not.toHaveBeenCalled();
      expect(mockSetFilesLoading).toHaveBeenCalledWith(false);
    });

    it.each([
      ['supports images', true],
      ['is not yet known', undefined],
    ])('keeps images when the model %s', async (_label, supportsVision) => {
      mockConversation = chatConversation;
      mockSupportsVision = supportsVision;

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      await act(async () => {
        await result.current.handleFiles([imageFile()], chatRouting);
      });

      expect(validatedNames()).toEqual(['photo.png']);
      expect(mockShowToast).not.toHaveBeenCalled();
    });

    it('keeps Work images routed to code execution for a text-only model', async () => {
      mockConversation = chatConversation;
      mockSupportsVision = false;

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      await act(async () => {
        await result.current.handleFiles([imageFile()], {
          interactionMode: InteractionMode.work,
          dataAnalysisAvailable: true,
        });
      });

      expect(validatedNames()).toEqual(['photo.png']);
    });

    it('keeps agent builder image uploads, which are agent files rather than image input', async () => {
      mockConversation = chatConversation;
      mockSupportsVision = false;

      const useFileHandling = await loadHook();
      const { result } = renderHook(() =>
        useFileHandling({ additionalMetadata: { agent_id: 'agent-123' } }),
      );

      await act(async () => {
        await result.current.handleFiles([imageFile()]);
      });

      expect(validatedNames()).toEqual(['photo.png']);
    });
  });

  describe('endpointOverride', () => {
    it('blocks image uploads for file search before validation and upload', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: EModelEndpoint.agents,
        endpointType: EModelEndpoint.agents,
        agent_id: 'agent-123',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());
      const imageFile = new File(['image'], 'photo.png', { type: 'image/png' });

      await act(async () => {
        await result.current.handleFiles([imageFile], EToolResources.file_search);
      });

      expect(mockSetFilesLoading).toHaveBeenCalledWith(false);
      expect(mockValidateFiles).not.toHaveBeenCalled();
      expect(mockMutate).not.toHaveBeenCalled();
    });

    it('validates each automatically routed file against its selected destination', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: EModelEndpoint.agents,
        endpointType: EModelEndpoint.agents,
        agent_id: 'agent-123',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());
      const documentFile = new File(['document'], 'brief.pdf', { type: 'application/pdf' });
      const imageFile = new File(['image'], 'photo.png', { type: 'image/png' });

      await act(async () => {
        await result.current.handleFiles([documentFile, imageFile], {
          interactionMode: InteractionMode.chat,
          fileSearchAvailable: true,
          dataAnalysisAvailable: true,
        });
      });

      const validateCall = mockValidateFiles.mock.calls[0][0];
      expect(validateCall.getToolResource(documentFile)).toBe(EToolResources.file_search);
      expect(validateCall.getToolResource(imageFile)).toBeUndefined();
    });

    it('uses conversation endpoint when no override is provided', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'openAI',
        endpointType: 'custom',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockValidateFiles).toHaveBeenCalledTimes(1);
      const validateCall = mockValidateFiles.mock.calls[0][0];
      const configResult = getEndpointFileConfig({
        endpoint: 'openAI',
        endpointType: 'custom',
        fileConfig: null,
      });
      expect(validateCall.endpointFileConfig).toEqual(configResult);
    });

    it('uses endpointOverride for validation instead of conversation endpoint', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'openAI',
        endpointType: 'custom',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() =>
        useFileHandling({ endpointOverride: EModelEndpoint.agents }),
      );

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockValidateFiles).toHaveBeenCalledTimes(1);
      const validateCall = mockValidateFiles.mock.calls[0][0];
      const agentsConfig = getEndpointFileConfig({
        endpoint: EModelEndpoint.agents,
        endpointType: EModelEndpoint.agents,
        fileConfig: null,
      });
      expect(validateCall.endpointFileConfig).toEqual(agentsConfig);
    });

    it('falls back to conversation endpoint when endpointOverride is undefined', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'anthropic',
        endpointType: undefined,
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling({ endpointOverride: undefined }));

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockValidateFiles).toHaveBeenCalledTimes(1);
      const validateCall = mockValidateFiles.mock.calls[0][0];
      const anthropicConfig = getEndpointFileConfig({
        endpoint: 'anthropic',
        endpointType: undefined,
        fileConfig: null,
      });
      expect(validateCall.endpointFileConfig).toEqual(anthropicConfig);
    });

    it('sends correct endpoint in upload form data when override is set', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'openAI',
        endpointType: 'custom',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() =>
        useFileHandling({
          endpointOverride: EModelEndpoint.agents,
          additionalMetadata: { agent_id: 'agent-123' },
        }),
      );

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('endpoint')).toBe(EModelEndpoint.agents);
      expect(formData.get('endpointType')).toBe(EModelEndpoint.agents);
      expect(formData.get('conversationId')).toBeNull();
    });

    it('does not enter assistants upload path when override is agents', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'assistants',
        endpointType: 'assistants',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() =>
        useFileHandling({
          endpointOverride: EModelEndpoint.agents,
          additionalMetadata: { agent_id: 'agent-123' },
        }),
      );

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('endpoint')).toBe(EModelEndpoint.agents);
      expect(formData.get('message_file')).toBeNull();
      expect(formData.get('version')).toBeNull();
      expect(formData.get('model')).toBeNull();
      expect(formData.get('assistant_id')).toBeNull();
    });

    it('enters assistants path without override when conversation is assistants', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'assistants',
        endpointType: 'assistants',
        assistant_id: 'asst-456',
        model: 'gpt-4',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('endpoint')).toBe('assistants');
      expect(formData.get('message_file')).toBe('true');
    });

    it('falls back to "default" when no conversation endpoint and no override', async () => {
      mockConversation = {
        conversationId: Constants.NEW_CONVO as string,
        endpoint: null,
        endpointType: undefined,
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('endpoint')).toBe('default');
      expect(formData.get('conversationId')).toBeNull();
    });

    it('sends temporary flag for temporary chat uploads', async () => {
      mockIsTemporary = true;
      mockConversation = {
        conversationId: Constants.NEW_CONVO as string,
        endpoint: 'openAI',
        endpointType: 'custom',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() => useFileHandling());

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('conversationId')).toBeNull();
      expect(formData.get('isTemporary')).toBe('true');
    });

    it('does not send temporary flag for assistant builder uploads', async () => {
      mockIsTemporary = true;
      mockConversation = {
        conversationId: 'temporary-convo',
        endpoint: 'openAI',
        endpointType: 'custom',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() =>
        useFileHandling({
          additionalMetadata: { assistant_id: 'asst-123' },
        }),
      );

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('assistant_id')).toBe('asst-123');
      expect(formData.get('conversationId')).toBeNull();
      expect(formData.get('isTemporary')).toBeNull();
    });

    it('does not send temporary flag for agent builder uploads', async () => {
      mockIsTemporary = true;
      mockConversation = {
        conversationId: 'temporary-convo',
        endpoint: 'openAI',
        endpointType: 'custom',
      };

      const useFileHandling = await loadHook();
      const { result } = renderHook(() =>
        useFileHandling({
          endpointOverride: EModelEndpoint.agents,
          additionalMetadata: { agent_id: 'agent-123' },
        }),
      );

      const textFile = new File(['hello'], 'test.txt', { type: 'text/plain' });

      await act(async () => {
        await result.current.handleFiles([textFile]);
      });

      expect(mockMutate).toHaveBeenCalledTimes(1);
      const formData: FormData = mockMutate.mock.calls[0][0];
      expect(formData.get('agent_id')).toBe('agent-123');
      expect(formData.get('conversationId')).toBeNull();
      expect(formData.get('isTemporary')).toBeNull();
    });
  });

  describe('classification-aware uploads', () => {
    it('promotes the active conversation to protected_b after an allowed classified upload', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'openAI',
        endpointType: 'openAI',
        classificationMode: 'auto',
        classification: 'unclassified',
        dataClassification: 'unclassified',
      };

      const useFileHandling = await loadHook();
      renderHook(() => useFileHandling());

      expect(latestUploadOptions?.onSuccess).toBeDefined();

      await act(async () => {
        latestUploadOptions?.onSuccess?.({
          temp_file_id: 'temp-file-id',
          file_id: 'file-id',
          filepath: '/uploads/file.pdf',
          type: 'application/pdf',
          height: 0,
          width: 0,
          filename: 'file.pdf',
          source: 'local',
          embedded: false,
          detectedClassification: 'protected_a',
          classificationSourceKey: 'Sensitivity',
          classificationRawValue: 'Protected A',
          chatClassification: 'protected_b',
          metadata: {
            detectedClassification: 'protected_a',
            classificationSourceKey: 'Sensitivity',
            classificationRawValue: 'Protected A',
            chatClassification: 'protected_b',
          },
        } as never);
      });

      expect(mockSetConversation).toHaveBeenCalledWith(expect.any(Function));
      const updateConversation = mockSetConversation.mock.calls[0][0] as (
        conversation: typeof mockConversation,
      ) => typeof mockConversation;
      expect(updateConversation(mockConversation)).toEqual(
        expect.objectContaining({
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
        }),
      );
    });

    it('promotes agent-backed chat message uploads before refreshing agent files', async () => {
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'agents',
        endpointType: 'agents',
        agent_id: 'agent-123',
        classificationMode: 'auto',
        classification: 'unclassified',
        dataClassification: 'unclassified',
      };

      const useFileHandling = await loadHook();
      renderHook(() => useFileHandling());

      await act(async () => {
        latestUploadOptions?.onSuccess?.({
          temp_file_id: 'temp-file-id',
          file_id: 'file-id',
          filepath: '/uploads/file.pdf',
          type: 'application/pdf',
          height: 0,
          width: 0,
          filename: 'file.pdf',
          source: 'text',
          embedded: false,
          detectedClassification: 'protected_b',
          chatClassification: 'protected_b',
          metadata: {
            detectedClassification: 'protected_b',
            chatClassification: 'protected_b',
          },
        } as never);
      });

      expect(mockSetConversation).toHaveBeenCalledWith(expect.any(Function));
      const updateConversation = mockSetConversation.mock.calls[0][0] as (
        conversation: typeof mockConversation,
      ) => typeof mockConversation;
      expect(updateConversation(mockConversation)).toEqual(
        expect.objectContaining({
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
        }),
      );
    });

    it.each([
      ['guardrail_blocked', ['jailbreak'], 1326],
      ['guardrail_blocked', ['hate'], 1326],
      ['guardrail_unavailable', [], null],
    ] as const)(
      'shows upload safety reference, rule and duration for %s',
      async (code, ruleIds, evaluationMs) => {
        jest.useFakeTimers();
        const useFileHandling = await loadHook();
        renderHook(() => useFileHandling());
        const body = new FormData();
        body.append('file_id', 'synthetic-file');
        const errorId = '387882c7-9682-4b5c-9897-ed73ead71546';
        await act(async () => {
          latestUploadOptions?.onError?.(
            {
              response: {
                data: {
                  code,
                  message: 'synthetic-private-provider-message',
                  guardrail: { errorId, ruleIds, evaluationMs },
                },
              },
            },
            body,
          );
        });
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
        const toast = mockShowToast.mock.calls.at(-1)?.[0];
        expect(toast.message).toContain(errorId);
        expect(toast.message).toContain(
          evaluationMs === null ? 'com_error_guardrail_duration_unavailable' : '1326',
        );
        if (code === 'guardrail_blocked') expect(toast.message).toContain(ruleIds[0]);
        expect(toast.message).not.toContain('synthetic-private-provider-message');
        expect(mockSetConversation).not.toHaveBeenCalled();
        jest.useRealTimers();
      },
    );

    it('shows a descriptive classification rejection toast and leaves chat state unchanged', async () => {
      jest.useFakeTimers();
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'openAI',
        endpointType: 'openAI',
        classificationMode: 'auto',
        classification: 'unclassified',
        dataClassification: 'unclassified',
      };

      const useFileHandling = await loadHook();
      renderHook(() => useFileHandling());

      const formData = new FormData();
      formData.append('file_id', 'temp-file-id');

      await act(async () => {
        latestUploadOptions?.onError?.(
          {
            response: {
              data: {
                error: 'upload_document_classification_blocked',
                detectedClassification: 'secret',
                classificationSourceKey: 'Sensitivity',
                classificationRawValue: 'Secret',
              },
            },
          } as never,
          formData,
        );
        jest.runAllTimers();
      });

      await waitFor(() => expect(mockShowToast).toHaveBeenCalled());

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining(
            'This file was rejected because its detected classification is above Protected B.',
          ),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Detected classification: Secret.'),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.not.stringContaining('Trusted source: Sensitivity = "Secret".'),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.not.stringContaining('Secret"'),
        }),
      );
      expect(mockSetConversation).not.toHaveBeenCalled();
    });

    it('shows the MSIP release label instead of the normalized Secret classification', async () => {
      jest.useFakeTimers();
      const useFileHandling = await loadHook();
      renderHook(() => useFileHandling());

      const formData = new FormData();
      formData.append('file_id', 'temp-file-id');

      await act(async () => {
        latestUploadOptions?.onError?.(
          {
            response: {
              data: {
                error: 'upload_document_classification_blocked',
                detectedClassification: 'secret',
                msipLabelGuid: 'abcdef00-0000-4000-8000-000000000016',
                msipLabelName: 'Cabinet Confidences',
              },
            },
          } as never,
          formData,
        );
        jest.runAllTimers();
      });

      await waitFor(() => expect(mockShowToast).toHaveBeenCalled());

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Detected classification: Cabinet Confidences.'),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.not.stringContaining('Detected classification: Secret.'),
        }),
      );
    });

    it('shows a localized required-classification toast for Office uploads', async () => {
      jest.useFakeTimers();
      const useFileHandling = await loadHook();
      renderHook(() => useFileHandling());

      const formData = new FormData();
      formData.append('file_id', 'temp-file-id');

      await act(async () => {
        latestUploadOptions?.onError?.(
          {
            response: {
              data: {
                error: 'upload_document_classification_required',
              },
            },
          } as never,
          formData,
        );
        jest.runAllTimers();
      });

      await waitFor(() => expect(mockShowToast).toHaveBeenCalled());

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Microsoft Office documents must be classified before upload.',
        }),
      );
    });

    it('shows a dedicated toast when a protected file is blocked because Protected B is disabled', async () => {
      jest.useFakeTimers();
      mockConversation = {
        conversationId: 'convo-1',
        endpoint: 'openAI',
        endpointType: 'openAI',
        classificationMode: 'unclassified',
        classification: 'unclassified',
        dataClassification: 'unclassified',
      };

      const useFileHandling = await loadHook();
      renderHook(() => useFileHandling());

      const formData = new FormData();
      formData.append('file_id', 'temp-file-id');

      await act(async () => {
        latestUploadOptions?.onError?.(
          {
            response: {
              data: {
                error: 'upload_document_classification_protected_b_disabled',
                detectedClassification: 'protected_a',
                classificationSourceKey: 'Sensitivity',
                classificationRawValue: 'Protected A',
              },
            },
          } as never,
          formData,
        );
        jest.runAllTimers();
      });

      await waitFor(() => expect(mockShowToast).toHaveBeenCalled());

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining(
            'This protected document cannot be uploaded because Protected B uploads are currently disabled.',
          ),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Detected classification: Protected A.'),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.not.stringContaining('Sensitivity = "Protected A"'),
        }),
      );
      expect(mockSetConversation).not.toHaveBeenCalled();
    });
  });
});
