import { renderHook, act } from '@testing-library/react';
import { FileSources } from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import useUpdateFiles from '../useUpdateFiles';

const mockSetFilesToDelete = jest.fn();

jest.mock('../useSetFilesToDelete', () => ({
  __esModule: true,
  default: jest.fn(() => mockSetFilesToDelete),
}));

describe('useUpdateFiles', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const createFile = (overrides: Partial<ExtendedFile> = {}): ExtendedFile => ({
    file_id: 'temp-file-id',
    temp_file_id: 'temp-file-id',
    type: 'image/png',
    filepath: '/images/temp-file-id.png',
    filename: 'image.png',
    progress: 0.5,
    size: 1024,
    source: FileSources.local,
    ...overrides,
  });

  const createState = (initialFiles: Map<string, ExtendedFile>) => {
    let files = initialFiles;
    const setFiles = jest.fn((updater) => {
      files = typeof updater === 'function' ? updater(files) : updater;
    });
    return {
      get files() {
        return files;
      },
      setFiles,
    };
  };

  it('rekeys a file when upload success replaces the temp id with the server id', () => {
    const state = createState(new Map([['temp-file-id', createFile()]]));
    const { result } = renderHook(() => useUpdateFiles(state.setFiles));

    act(() => {
      result.current.updateFileById('temp-file-id', {
        file_id: 'server-file-id',
        temp_file_id: 'temp-file-id',
        progress: 1,
      });
    });

    expect(state.files.has('temp-file-id')).toBe(false);
    expect(state.files.get('server-file-id')?.file_id).toBe('server-file-id');
    expect(state.files.get('server-file-id')?.temp_file_id).toBe('temp-file-id');
  });

  it('deletes stale temp-keyed entries whose value has the server id', () => {
    const staleFile = createFile({
      file_id: 'server-file-id',
      temp_file_id: 'temp-file-id',
      progress: 1,
    });
    const state = createState(new Map([['temp-file-id', staleFile]]));
    const { result } = renderHook(() => useUpdateFiles(state.setFiles));

    act(() => {
      result.current.deleteFileById('server-file-id');
    });

    expect(state.files.size).toBe(0);
    expect(mockSetFilesToDelete).toHaveBeenCalledWith({});
  });
});
