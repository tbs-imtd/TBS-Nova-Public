const { Readable } = require('stream');

const mockUploadData = jest.fn().mockResolvedValue(undefined);
const mockUploadStream = jest.fn().mockResolvedValue(undefined);
const mockDelete = jest.fn().mockResolvedValue(undefined);
const mockDownload = jest.fn();
const mockCreateIfNotExists = jest.fn().mockResolvedValue(undefined);
const mockListBlobsFlat = jest.fn().mockReturnValue([]);
const mockGetBlockBlobClient = jest.fn(() => ({
  uploadData: mockUploadData,
  uploadStream: mockUploadStream,
  delete: mockDelete,
  download: mockDownload,
}));
const mockGetAzureContainerClient = jest.fn();
const mockDeleteRagFile = jest.fn().mockResolvedValue(undefined);

jest.mock('@librechat/api', () => {
  const actual = jest.requireActual('@librechat/api');
  return {
    ...actual,
    getAzureContainerClient: (...args) => mockGetAzureContainerClient(...args),
    deleteRagFile: (...args) => mockDeleteRagFile(...args),
  };
});

jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  const { Readable: MockReadable } = require('stream');
  return {
    ...actual,
    createReadStream: jest.fn(() => MockReadable.from(['file-bytes'])),
    promises: {
      ...actual.promises,
      stat: jest.fn().mockResolvedValue({ size: 10 }),
    },
  };
});

const {
  saveBufferToAzure,
  uploadFileToAzure,
  getAzureFileStream,
  deleteFileFromAzure,
} = require('./crud');

describe('Azure blob CRUD', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAzureContainerClient.mockResolvedValue({
      createIfNotExists: mockCreateIfNotExists,
      getBlockBlobClient: mockGetBlockBlobClient,
      listBlobsFlat: mockListBlobsFlat,
    });
    mockDownload.mockResolvedValue({
      readableStreamBody: Readable.from(['blob-bytes']),
    });
  });

  it('uploads privately and returns a Nova path plus storageKey', async () => {
    const result = await saveBufferToAzure({
      userId: 'user-1',
      buffer: Buffer.from('hello'),
      fileName: 'photo.webp',
      fileId: 'file-1',
      basePath: 'images',
    });

    expect(mockCreateIfNotExists).toHaveBeenCalledWith();
    expect(mockGetBlockBlobClient).toHaveBeenCalledWith('images/user-1/photo.webp');
    expect(result).toEqual({
      filepath: '/api/files/file-1/content',
      storageKey: 'images/user-1/photo.webp',
    });
  });

  it('returns an /images path for avatars without a file id', async () => {
    const result = await saveBufferToAzure({
      userId: 'user-1',
      buffer: Buffer.from('avatar'),
      fileName: 'avatar-1.png',
    });

    expect(result).toEqual({
      filepath: '/images/user-1/avatar-1.png',
      storageKey: 'images/user-1/avatar-1.png',
    });
  });

  it('streams uploads with a content URL and storageKey', async () => {
    const result = await uploadFileToAzure({
      req: { user: { id: 'user-1' } },
      file: { path: '/tmp/upload.pdf' },
      file_id: 'file-9',
      basePath: 'uploads',
    });

    expect(result.filepath).toBe('/api/files/file-9/content');
    expect(result.storageKey).toBe('uploads/user-1/file-9__upload.pdf');
    expect(result.bytes).toBe(10);
  });

  it('streams from storageKey, legacy URLs, and /images paths', async () => {
    await getAzureFileStream({}, 'images/user-1/photo.webp');
    expect(mockGetBlockBlobClient).toHaveBeenCalledWith('images/user-1/photo.webp');

    await getAzureFileStream(
      {},
      'https://account.blob.core.windows.net/files/images/user-1/photo.webp',
    );
    expect(mockGetAzureContainerClient).toHaveBeenCalledWith('files');

    await getAzureFileStream({}, '/images/user-1/photo.webp');
    expect(mockGetBlockBlobClient).toHaveBeenCalledWith('images/user-1/photo.webp');
  });

  it('rejects content API paths without a storageKey', async () => {
    await expect(getAzureFileStream({}, '/api/files/file-1/content')).rejects.toThrow(/storageKey/);
  });

  it('deletes by storageKey and rejects foreign user paths', async () => {
    await deleteFileFromAzure(
      { user: { id: 'user-1' } },
      {
        storageKey: 'images/user-1/photo.webp',
        filepath: '/api/files/file-1/content',
      },
    );
    expect(mockDelete).toHaveBeenCalled();

    await expect(
      deleteFileFromAzure(
        { user: { id: 'user-1' } },
        { storageKey: 'images/other-user/photo.webp' },
      ),
    ).rejects.toThrow('User ID not found in blob path');
  });

  it('recovers private blobs from retention retries created before storageKey was persisted', async () => {
    mockListBlobsFlat.mockImplementation(({ prefix }) =>
      prefix === 'uploads/user-1/'
        ? [
            { name: 'uploads/user-1/file-1__document.pdf' },
            { name: 'uploads/user-1/unrelated__document.pdf' },
          ]
        : [],
    );

    await deleteFileFromAzure(
      { user: { id: 'user-1' } },
      {
        file_id: 'file-1',
        filepath: '/api/files/file-1/content',
      },
    );

    expect(mockListBlobsFlat).toHaveBeenCalledWith({ prefix: 'images/user-1/' });
    expect(mockListBlobsFlat).toHaveBeenCalledWith({ prefix: 'uploads/user-1/' });
    expect(mockGetBlockBlobClient).toHaveBeenCalledWith('uploads/user-1/file-1__document.pdf');
    expect(mockGetBlockBlobClient).not.toHaveBeenCalledWith(
      'uploads/user-1/unrelated__document.pdf',
    );
  });
});
