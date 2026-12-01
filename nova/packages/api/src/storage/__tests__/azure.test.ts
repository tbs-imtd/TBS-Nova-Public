import {
  buildAzureBlobPath,
  buildAzurePublicPath,
  isAzureContentApiPath,
  resolveAzureBlobLocator,
} from '../azure';

describe('Azure blob path helpers', () => {
  it('builds user-scoped blob paths', () => {
    expect(
      buildAzureBlobPath({
        userId: 'user-1',
        fileName: 'photo.webp',
        basePath: 'images',
      }),
    ).toBe('images/user-1/photo.webp');
  });

  it('builds Nova content URLs when a file id is present', () => {
    expect(
      buildAzurePublicPath({
        fileId: 'file-123',
        userId: 'user-1',
        fileName: 'doc.pdf',
        basePath: 'uploads',
      }),
    ).toBe('/api/files/file-123/content');
  });

  it('builds /images paths for avatars without a file id', () => {
    expect(
      buildAzurePublicPath({
        userId: 'user-1',
        fileName: 'avatar-1.png',
      }),
    ).toBe('/images/user-1/avatar-1.png');
  });

  it('detects content API paths', () => {
    expect(isAzureContentApiPath('/api/files/file-123/content')).toBe(true);
    expect(isAzureContentApiPath('/images/user-1/avatar.png')).toBe(false);
  });

  it('resolves storage keys and Nova-relative image paths', () => {
    expect(resolveAzureBlobLocator('images/user-1/photo.webp', 'data')).toEqual({
      containerName: 'data',
      blobPath: 'images/user-1/photo.webp',
    });
    expect(resolveAzureBlobLocator('/images/user-1/photo.webp', 'data')).toEqual({
      containerName: 'data',
      blobPath: 'images/user-1/photo.webp',
    });
  });

  it('resolves legacy Azure blob URLs including the container name', () => {
    expect(
      resolveAzureBlobLocator(
        'https://account.blob.core.windows.net/files/images/user-1/photo.webp',
        'data',
      ),
    ).toEqual({
      containerName: 'files',
      blobPath: 'images/user-1/photo.webp',
    });
  });

  it('rejects content API paths without a storage key', () => {
    expect(() => resolveAzureBlobLocator('/api/files/file-123/content', 'data')).toThrow(
      /storageKey/,
    );
  });
});
