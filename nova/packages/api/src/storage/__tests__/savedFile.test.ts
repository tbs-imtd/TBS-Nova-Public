import { getStoredFileLocator, unpackSavedFile } from '../savedFile';

describe('saved file helpers', () => {
  it('unpacks string save results', () => {
    expect(unpackSavedFile('/images/user/file.png')).toEqual({
      filepath: '/images/user/file.png',
    });
  });

  it('unpacks object save results', () => {
    expect(
      unpackSavedFile({
        filepath: '/api/files/file-1/content',
        storageKey: 'images/user/file.png',
      }),
    ).toEqual({
      filepath: '/api/files/file-1/content',
      storageKey: 'images/user/file.png',
    });
  });

  it('prefers storageKey when locating a stored file', () => {
    expect(
      getStoredFileLocator({
        filepath: '/api/files/file-1/content?v=2',
        storageKey: 'images/user/file.png?v=2',
      }),
    ).toBe('images/user/file.png');
  });

  it('falls back to filepath when storageKey is missing', () => {
    expect(getStoredFileLocator({ filepath: '/images/user/file.png?v=9' })).toBe(
      '/images/user/file.png',
    );
  });
});
