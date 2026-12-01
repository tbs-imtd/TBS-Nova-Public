const { Readable } = require('node:stream');

const mockRenderPresentationPdf = jest.fn();
const mockUpdateFile = jest.fn();
const mockFindFileById = jest.fn();
const mockGetStrategyFunctions = jest.fn();

jest.mock('@librechat/api', () => ({
  getStorageMetadata: jest.fn(() => ({})),
  unpackSavedFile: (saved) => {
    if (typeof saved === 'string') {
      return { filepath: saved };
    }
    return saved;
  },
  renderPresentationPdf: (...args) => mockRenderPresentationPdf(...args),
  PRESENTATION_PREVIEW_VERSION: 1,
  PRESENTATION_PREVIEW_MAX_INPUT_BYTES: 25 * 1024 * 1024,
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn() },
}));

jest.mock('~/models', () => ({
  updateFile: (...args) => mockUpdateFile(...args),
  findFileById: (...args) => mockFindFileById(...args),
}));

jest.mock('./strategies', () => ({
  getStrategyFunctions: (...args) => mockGetStrategyFunctions(...args),
}));

const {
  createPresentationPreview,
  startPresentationPreview,
  streamPresentationPreview,
} = require('./presentation');

const baseFile = {
  file_id: 'deck-1',
  filename: 'deck.pptx',
  type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  user: 'owner-1',
  tenantId: 'tenant-1',
  source: 'local',
  filepath: '/uploads/deck-1.pptx',
  previewRevision: 'revision-1',
  status: 'ready',
  text: '<section>Fallback</section>',
  renderedPreview: null,
};

describe('presentation preview service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('falls back instead of storing a derivative through a public-only strategy', async () => {
    await expect(
      createPresentationPreview({
        source: 'firebase',
        userId: 'owner-1',
        tenantId: 'tenant-1',
        fileId: 'deck-1',
        previewRevision: 'revision-1',
      }),
    ).resolves.toBeNull();
    expect(mockGetStrategyFunctions).not.toHaveBeenCalled();
  });

  it('reuses a current derivative without claiming another conversion', async () => {
    const file = {
      ...baseFile,
      previewKind: 'presentation-pdf',
      previewVersion: 1,
      renderedPreview: { filepath: '/uploads/deck-1-preview.pdf' },
    };

    await expect(startPresentationPreview({ req: {}, file })).resolves.toEqual({
      statusCode: 200,
      file,
    });
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockRenderPresentationPdf).not.toHaveBeenCalled();
  });

  it('claims a historical deck conditionally and retains its text fallback', async () => {
    const claimed = { ...baseFile, status: 'pending' };
    mockUpdateFile
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce({ ...baseFile, previewKind: 'html' });
    mockGetStrategyFunctions.mockReturnValue({
      getDownloadStream: jest.fn().mockResolvedValue(Readable.from([Buffer.from('pptx')])),
      saveBuffer: jest.fn(),
    });
    mockRenderPresentationPdf.mockResolvedValue(null);

    await expect(startPresentationPreview({ req: { user: {} }, file: baseFile })).resolves.toEqual({
      statusCode: 202,
      file: claimed,
    });
    expect(mockUpdateFile).toHaveBeenNthCalledWith(
      1,
      { file_id: 'deck-1', status: 'pending', previewError: null },
      {
        status: { $ne: 'pending' },
        $or: [
          { previewVersion: { $ne: 1 } },
          { previewKind: { $ne: 'presentation-pdf' } },
          { renderedPreview: null },
        ],
        previewRevision: 'revision-1',
      },
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockUpdateFile).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        file_id: 'deck-1',
        status: 'ready',
        previewKind: 'html',
        renderedPreview: null,
      }),
      { previewRevision: 'revision-1' },
    );
  });

  it('streams only the linked derivative with inline private headers', async () => {
    const pipe = jest.fn((res) => res);
    const getDownloadStream = jest.fn().mockResolvedValue({ pipe });
    mockGetStrategyFunctions.mockReturnValue({ getDownloadStream });
    const setHeader = jest.fn();
    const res = { setHeader, status: jest.fn(), json: jest.fn() };
    const file = {
      ...baseFile,
      previewKind: 'presentation-pdf',
      previewVersion: 1,
      renderedPreview: {
        type: 'application/pdf',
        source: 'local',
        filepath: '/private/derived.pdf?signature=secret',
      },
    };

    await streamPresentationPreview({ req: { user: { id: 'viewer' } }, res, file });

    expect(getDownloadStream).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ id: 'owner-1' }) }),
      '/private/derived.pdf',
    );
    expect(setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
    expect(setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'inline; filename="presentation-preview.pdf"',
    );
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(pipe).toHaveBeenCalledWith(res);
  });
});
