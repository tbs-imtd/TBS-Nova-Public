import type { SaveURLResult } from './types';

export type SavedFileInput = string | (Partial<SaveURLResult> & { filepath?: string | null });

export function unpackSavedFile(saved: SavedFileInput | null | undefined): SaveURLResult {
  if (saved == null) {
    throw new Error('Storage backend did not return a saved file');
  }
  if (typeof saved === 'string') {
    if (!saved) {
      throw new Error('Storage backend did not return a file path');
    }
    return { filepath: saved };
  }
  if (typeof saved.filepath !== 'string' || saved.filepath === '') {
    throw new Error('Storage backend did not return a file path');
  }
  return {
    filepath: saved.filepath,
    ...(saved.storageKey ? { storageKey: saved.storageKey } : {}),
    ...(saved.storageRegion ? { storageRegion: saved.storageRegion } : {}),
    ...(typeof saved.bytes === 'number' ? { bytes: saved.bytes } : {}),
    ...(saved.type ? { type: saved.type } : {}),
    ...(saved.dimensions ? { dimensions: saved.dimensions } : {}),
  };
}

export function getStoredFileLocator(
  file: { storageKey?: string | null; filepath?: string | null } | string | null | undefined,
): string {
  if (typeof file === 'string') {
    return file.split('?')[0];
  }
  const raw = file?.storageKey || file?.filepath || '';
  return raw.split('?')[0];
}
