/**
 * With guardrails on, a code-execution output is released only with an approval of its
 * exact stored bytes: every owner route that serves bytes, preview text, a rendered preview or
 * a signed URL refuses a record without one (legacy, pending, rejected) and a swapped object.
 */

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { warn: jest.fn(), debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  activeExpirationFilter: () => ({}),
}));

const mockEmitSecurityEvent = jest.fn(async () => undefined);
const mockRefreshS3FileUrls = jest.fn(async () => undefined);
jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  emitSecurityEvent: (...args) => mockEmitSecurityEvent(...args),
  refreshS3FileUrls: (...args) => mockRefreshS3FileUrls(...args),
}));

const mockGetFiles = jest.fn();
const mockFindFileById = jest.fn();
jest.mock('~/models', () => ({
  getFiles: (...args) => mockGetFiles(...args),
  findFileById: (...args) => mockFindFileById(...args),
  updateFile: jest.fn(),
  getAgents: jest.fn().mockResolvedValue([]),
  batchUpdateFiles: jest.fn(),
}));

const mockGetStrategyFunctions = jest.fn();
jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: (...args) => mockGetStrategyFunctions(...args),
}));

const mockStreamPresentationPreview = jest.fn(async ({ res }) => res.status(200).end('pdf'));
jest.mock('~/server/services/Files/presentation', () => ({
  startPresentationPreview: jest.fn(async () => ({ statusCode: 202, file: {} })),
  streamPresentationPreview: (...args) => mockStreamPresentationPreview(...args),
}));

jest.mock('~/server/services/Files/process', () => ({
  filterFile: jest.fn(),
  processFileUpload: jest.fn(),
  processDeleteRequest: jest.fn(),
  processAgentFileUpload: jest.fn(),
}));

jest.mock('~/server/controllers/assistants/helpers', () => ({ getOpenAIClient: jest.fn() }));
jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: jest.fn(() => (_req, _res, next) => next()),
}));
jest.mock('~/server/middleware', () => ({
  messageIpLimiter: (_req, _res, next) => next(),
  messageUserLimiter: (_req, _res, next) => next(),
}));
jest.mock('~/server/services/PermissionService', () => ({
  checkPermission: jest.fn(() => (_req, _res, next) => next()),
  getEffectivePermissions: jest.fn().mockResolvedValue(0),
}));
jest.mock('~/server/services/Files', () => ({ hasAccessToFilesViaAgent: jest.fn() }));
jest.mock('~/server/utils/files', () => ({
  cleanFileName: (name) => name,
  getContentDisposition: (name) => `attachment; filename="${name}"`,
  resolveTempUploadPath: jest.fn(),
}));
jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({ get: jest.fn(), set: jest.fn() })),
  violationCache: jest.fn(() => ({ get: jest.fn(), set: jest.fn() })),
}));
jest.mock('~/server/services/AuditService', () => ({
  trackFileEvent: jest.fn(),
  trackChatRejected: jest.fn(),
  trackMSIPUploadBlocked: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const { Readable } = require('stream');
const { createHash } = require('crypto');
const filesRouter = require('./files');

const USER = 'user-123';
const approvedBytes = Buffer.from('item,cost\nLaptops,12\n');
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const originalEnv = { ...process.env };

function codeOutput({ release = true, bytes = approvedBytes, contentHash } = {}) {
  return {
    file_id: 'code-file',
    user: USER,
    filename: 'data.csv',
    filepath: '/uploads/user-123/code-file__data.csv',
    type: 'text/csv',
    source: 'local',
    context: 'execute_code',
    bytes: bytes.length,
    status: 'ready',
    metadata: {
      fileRole: 'deliverable',
      contentHash: contentHash ?? sha256(bytes),
      ...(release && {
        guardrailRelease: {
          version: 1,
          contentHash: sha256(bytes),
          sourceHash: sha256(bytes),
          bytes: bytes.length,
          classification: 'unclassified',
          screenedAt: '2026-10-10T00:00:00.000Z',
        },
      }),
    },
  };
}

function buildApp({ fileStrategy = 'local', userId = USER } = {}) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: userId, role: 'user' };
    req.config = { fileStrategy };
    next();
  });
  app.use('/files', filesRouter);
  return app;
}

let getDownloadStream;
let getDownloadURL;
const storeBytes = (bytes) => {
  getDownloadStream = jest.fn(async () => Readable.from([bytes]));
  getDownloadURL = jest.fn(async () => 'https://storage.example/signed');
  mockGetStrategyFunctions.mockReturnValue({ getDownloadStream, getDownloadURL });
};

const ROUTES = [
  ['download', (app) => request(app).get(`/files/download/${USER}/code-file`)],
  ['signed download', (app) => request(app).get(`/files/download/${USER}/code-file?direct=true`)],
  ['download URL', (app) => request(app).get(`/files/download-url/${USER}/code-file`)],
  ['content', (app) => request(app).get('/files/code-file/content')],
  ['preview text', (app) => request(app).get('/files/code-file/preview')],
  ['rendered preview', (app) => request(app).post('/files/code-file/presentation-preview')],
  [
    'rendered preview content',
    (app) => request(app).get('/files/code-file/presentation-preview/content'),
  ],
];

beforeEach(() => {
  jest.clearAllMocks();
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-generatedfilerelease-ledger-secret-0123456789';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
  storeBytes(Buffer.from('SECRET,sentinel\n'));
  mockFindFileById.mockResolvedValue({ text: 'SECRET', textFormat: 'text' });
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe.each(ROUTES)('%s of a code-execution output', (_name, send) => {
  it('is refused without a current approval (legacy, pending or rejected record)', async () => {
    mockGetFiles.mockResolvedValue([codeOutput({ release: false })]);

    const res = await send(buildApp());

    expect(res.status).toBe(404);
    expect(res.text).not.toContain('SECRET');
    expect(res.headers.location).toBeUndefined();
    expect(getDownloadStream).not.toHaveBeenCalled();
    expect(getDownloadURL).not.toHaveBeenCalled();
    expect(mockStreamPresentationPreview).not.toHaveBeenCalled();
    expect(mockEmitSecurityEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: 'audit.access.denied',
        outcome: 'denied',
        resourceId: 'code-file',
        reasonCode: 'GENERATED_FILE_WITHHELD',
      }),
      expect.anything(),
    );
    expect(JSON.stringify(mockEmitSecurityEvent.mock.calls.map(([event]) => event))).not.toMatch(
      /data\.csv|SECRET/,
    );
  });

  it('is refused when the approval is for other bytes than the record describes', async () => {
    mockGetFiles.mockResolvedValue([codeOutput({ contentHash: sha256(Buffer.from('v2')) })]);
    const res = await send(buildApp());
    expect(res.status).toBe(404);
  });
});

describe('approved code-execution outputs', () => {
  beforeEach(() => {
    mockGetFiles.mockResolvedValue([codeOutput()]);
  });

  it.each([
    ['download', `/files/download/${USER}/code-file`],
    ['content', '/files/code-file/content'],
  ])('%s serves exactly the approved bytes', async (_name, path) => {
    storeBytes(approvedBytes);
    const res = await request(buildApp()).get(path).buffer(true).parse(binaryParser);
    expect(res.status).toBe(200);
    expect(res.body.equals(approvedBytes)).toBe(true);
  });

  it.each([
    ['download', `/files/download/${USER}/code-file`],
    ['content', '/files/code-file/content'],
  ])(
    '%s refuses a stored object swapped after approval, even of the same size',
    async (_n, path) => {
      const swapped = Buffer.from('item,cost\nSECRET,121\n');
      expect(swapped.length).toBe(approvedBytes.length);
      storeBytes(swapped);
      const res = await request(buildApp()).get(path);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain('SECRET');
    },
  );

  it('previews approved records', async () => {
    mockFindFileById.mockResolvedValue({ text: 'Laptops', textFormat: 'text' });
    const preview = await request(buildApp()).get('/files/code-file/preview');
    expect(preview.body).toMatchObject({ status: 'ready', text: 'Laptops' });
  });
});

/**
 * A signed storage URL points at a mutable object (same-named outputs reuse the storage key)
 * and cannot be checked once issued, so approved outputs leave only through the verifying
 * proxy: no URL is minted, redirected to or listed.
 */
describe('signed storage URLs for approved code-execution outputs', () => {
  const signed =
    'https://bucket.s3.amazonaws.com/uploads/user-123/code-file__data.csv?X-Amz-Signature=abc';
  const s3Output = () => ({
    ...codeOutput(),
    source: 's3',
    storageKey: 'uploads/user-123/code-file__data.csv',
    filepath: signed,
  });

  beforeEach(() => {
    mockGetFiles.mockResolvedValue([s3Output()]);
  });

  it('download-url mints no URL, so the client uses the verifying download', async () => {
    storeBytes(approvedBytes);
    const res = await request(buildApp()).get(`/files/download-url/${USER}/code-file`);
    expect(res.status).toBe(501);
    expect(res.text).not.toContain('https://');
    expect(getDownloadURL).not.toHaveBeenCalled();
  });

  it('direct=true streams exactly the approved bytes instead of redirecting', async () => {
    storeBytes(approvedBytes);
    const res = await request(buildApp())
      .get(`/files/download/${USER}/code-file?direct=true`)
      .buffer(true)
      .parse(binaryParser);
    expect(res.status).toBe(200);
    expect(res.headers.location).toBeUndefined();
    expect(res.body.equals(approvedBytes)).toBe(true);
    expect(getDownloadURL).not.toHaveBeenCalled();
    expect(getDownloadStream).toHaveBeenCalledWith(expect.anything(), s3Output().storageKey);
    const metadata = decodeURIComponent(res.headers['x-file-metadata']);
    expect(metadata).not.toContain('X-Amz-Signature');
    expect(JSON.parse(metadata).filepath).toBe('/api/files/code-file/content');
  });

  it('direct=true refuses a same-size object swapped after approval', async () => {
    const swapped = Buffer.from('item,cost\nSECRET,121\n');
    expect(swapped.length).toBe(approvedBytes.length);
    storeBytes(swapped);
    const res = await request(buildApp()).get(`/files/download/${USER}/code-file?direct=true`);
    expect(res.status).toBe(404);
    expect(res.headers.location).toBeUndefined();
    expect(res.text).not.toContain('SECRET');
    expect(getDownloadURL).not.toHaveBeenCalled();
  });

  it('a user upload keeps its signed URL', async () => {
    storeBytes(Buffer.from('upload'));
    mockGetFiles.mockResolvedValue([{ ...s3Output(), context: 'message_attachment' }]);
    const res = await request(buildApp()).get(`/files/download-url/${USER}/code-file`);
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://storage.example/signed');
  });
});

describe('file listing', () => {
  const signed = 'https://bucket.s3.amazonaws.com/uploads/user-123/x?X-Amz-Signature=abc';

  it('omits unapproved code outputs and never lists or refreshes a signed URL for one', async () => {
    const upload = {
      file_id: 'upload',
      context: 'message_attachment',
      source: 's3',
      filepath: signed,
    };
    mockGetFiles.mockResolvedValue([
      { ...codeOutput(), source: 's3', filepath: signed },
      { ...codeOutput({ release: false }), file_id: 'legacy', source: 's3', filepath: signed },
      upload,
    ]);
    const res = await request(buildApp({ fileStrategy: 's3' })).get('/files');
    expect(res.status).toBe(200);
    expect(res.body.map((file) => file.file_id)).toEqual(['code-file', 'upload']);
    expect(res.body[0].filepath).toBe('/api/files/code-file/content');
    expect(res.body[1].filepath).toBe(signed);
    expect(mockRefreshS3FileUrls).toHaveBeenCalledWith([upload], expect.any(Function));
  });

  it('lists everything unchanged with guardrails off', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    mockGetFiles.mockResolvedValue([codeOutput({ release: false })]);
    const res = await request(buildApp()).get('/files');
    expect(res.body.map((file) => file.file_id)).toEqual(['code-file']);
  });
});

describe('refusal body', () => {
  it.each([
    ['en-CA', 'File not found'],
    ['fr-CA', 'Fichier introuvable'],
  ])('is localized (%s) and identical to a missing File', async (language, message) => {
    mockGetFiles.mockResolvedValue([codeOutput({ release: false })]);
    const withheld = await request(buildApp())
      .get('/files/code-file/content')
      .set('Accept-Language', language);
    mockGetFiles.mockResolvedValue([]);
    const missing = await request(buildApp())
      .get('/files/code-file/content')
      .set('Accept-Language', language);
    expect(withheld.status).toBe(404);
    expect(withheld.body).toEqual({ error: 'Not Found', code: 'file_not_found', message });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(withheld.body);
  });
});

describe('sandbox fallback links', () => {
  const path = '/files/code/download/abcdefghijklmnopqrstu/abcdefghijklmnopqrstu';

  it('are refused while guardrails are on', async () => {
    const res = await request(buildApp()).get(path);
    expect(res.status).toBe(404);
    expect(mockGetStrategyFunctions).not.toHaveBeenCalled();
  });

  it('keep their behaviour with guardrails off', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const stream = jest.fn(async () => ({ headers: {}, data: Readable.from(['x']) }));
    mockGetStrategyFunctions.mockReturnValue({ getDownloadStream: stream });
    const res = await request(buildApp()).get(path);
    expect(res.status).toBe(200);
    expect(stream).toHaveBeenCalled();
  });
});

describe('outside the release gate', () => {
  it('a user upload is served unchanged', async () => {
    storeBytes(Buffer.from('upload'));
    mockGetFiles.mockResolvedValue([
      { ...codeOutput({ release: false }), context: 'message_attachment' },
    ]);
    const res = await request(buildApp()).get(`/files/download/${USER}/code-file`);
    expect(res.status).toBe(200);
  });

  it('guardrails off serves records without an approval as before', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    mockGetFiles.mockResolvedValue([codeOutput({ release: false })]);
    const res = await request(buildApp()).get(`/files/download/${USER}/code-file`);
    expect(res.status).toBe(200);
  });
});

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

/**
 * Outputs produced while the Admin Center had screening off for their classification carry an
 * unscreened record, never an approval. Owner routes release them only while the live switch
 * for that classification is still off; a shared link never does.
 */
describe('outputs produced while screening was off', () => {
  const ProtectedBConfig = require('~/models/ProtectedBConfig');
  const unscreened = (classification = 'unclassified', chatClassification = classification) => {
    const record = codeOutput({ release: false });
    return {
      ...record,
      metadata: {
        ...record.metadata,
        chatClassification,
        guardrailUnscreened: {
          version: 1,
          contentHash: sha256(approvedBytes),
          sourceHash: sha256(approvedBytes),
          bytes: approvedBytes.length,
          classification,
          reason: 'screening_disabled',
          recordedAt: '2026-11-20T00:00:00.000Z',
        },
      },
    };
  };
  const storeSwitch = (guardrailsEnabledByClassification) =>
    jest.spyOn(ProtectedBConfig, 'findOne').mockReturnValue({
      lean: jest.fn().mockResolvedValue({ guardrailsEnabledByClassification }),
    });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['download', `/files/download/${USER}/code-file`],
    ['content', '/files/code-file/content'],
  ])('%s serves the exact bytes while the switch stays off', async (_name, path) => {
    storeSwitch({ unclassified: false });
    mockGetFiles.mockResolvedValue([unscreened()]);
    storeBytes(approvedBytes);
    const res = await request(buildApp()).get(path).buffer(true).parse(binaryParser);
    expect(res.status).toBe(200);
    expect(res.body.equals(approvedBytes)).toBe(true);
  });

  it.each(ROUTES)('%s is withheld again once the switch is back on', async (_name, send) => {
    storeSwitch({ unclassified: true });
    mockGetFiles.mockResolvedValue([unscreened()]);
    storeBytes(approvedBytes);
    const res = await send(buildApp());
    expect(res.status).toBe(404);
    expect(getDownloadStream).not.toHaveBeenCalled();
  });

  it('is withheld when only the other classification has screening off', async () => {
    storeSwitch({ protected_b: false });
    mockGetFiles.mockResolvedValue([unscreened('unclassified')]);
    storeBytes(approvedBytes);
    expect((await request(buildApp()).get('/files/code-file/content')).status).toBe(404);
  });

  it('is withheld from a viewer of an agent it is attached to, even while the switch is off', async () => {
    const { PermissionBits } = require('librechat-data-provider');
    storeSwitch({ unclassified: false });
    mockGetFiles.mockResolvedValue([unscreened()]);
    storeBytes(approvedBytes);
    // The owner shared an agent with the output attached; the viewer passes `fileAccess`.
    require('~/models').getAgents.mockResolvedValueOnce([
      {
        id: 'agent-1',
        author: USER,
        tool_resources: { execute_code: { file_ids: ['code-file'] } },
      },
    ]);
    require('~/server/services/PermissionService').getEffectivePermissions.mockResolvedValueOnce(
      PermissionBits.VIEW,
    );
    const res = await request(buildApp({ userId: 'viewer-456' })).get('/files/code-file/content');
    expect(res.status).toBe(404);
    expect(getDownloadStream).not.toHaveBeenCalled();
  });

  it('fails closed (withheld) when the switch cannot be read', async () => {
    jest.spyOn(ProtectedBConfig, 'findOne').mockReturnValue({
      lean: jest.fn().mockRejectedValue(new Error('synthetic database outage')),
    });
    mockGetFiles.mockResolvedValue([unscreened()]);
    storeBytes(approvedBytes);
    const res = await request(buildApp()).get('/files/code-file/content');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('synthetic database outage');
  });

  it('refuses swapped bytes even while the switch is off', async () => {
    storeSwitch({ unclassified: false });
    mockGetFiles.mockResolvedValue([unscreened()]);
    const swapped = Buffer.from('item,cost\nSECRET,121\n');
    expect(swapped.length).toBe(approvedBytes.length);
    storeBytes(swapped);
    const res = await request(buildApp()).get('/files/code-file/content');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('SECRET');
  });

  it('is listed only while the switch stays off, and reads nothing without such a File', async () => {
    const read = storeSwitch({ unclassified: false });
    mockGetFiles.mockResolvedValue([unscreened()]);
    expect((await request(buildApp()).get('/files')).body.map((f) => f.file_id)).toEqual([
      'code-file',
    ]);
    storeSwitch({ unclassified: true });
    expect((await request(buildApp()).get('/files')).body).toEqual([]);
    read.mockClear();
    mockGetFiles.mockResolvedValue([codeOutput()]);
    await request(buildApp()).get('/files');
    expect(ProtectedBConfig.findOne).not.toHaveBeenCalled();
  });
});
