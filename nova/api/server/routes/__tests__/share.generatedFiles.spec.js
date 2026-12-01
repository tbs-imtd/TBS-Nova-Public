/**
 * Shared links serve a code-execution output only as the exact approved version that was
 * shared: the snapshot pins the approval's content hash, a later approved version under the
 * same id (same name, same size, other content) is refused, no signed storage URL is issued,
 * and withheld outputs are not listed. Uses the real release logic; storage and records are
 * the only doubles.
 */

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { warn: jest.fn(), debug: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  emitSecurityEvent: jest.fn(async () => undefined),
  isFileSnapshotKillSwitchActive: jest.fn(() => false),
}));

// No database: the stored singleton reads as never saved, so screening uses medium thresholds.
jest.mock('~/models/ProtectedBConfig', () => ({
  findOne: jest.fn(() => ({ lean: jest.fn(async () => null) })),
}));

const mockGetFiles = jest.fn();
const mockGetSharedLinkFile = jest.fn();
const mockGetSharedMessages = jest.fn();
const mockBackfillSharedLinkFiles = jest.fn();
jest.mock('~/models', () => ({
  getFiles: (...args) => mockGetFiles(...args),
  updateFile: jest.fn(),
  getSharedMessages: (...args) => mockGetSharedMessages(...args),
  createSharedLink: jest.fn(),
  updateSharedLink: jest.fn(),
  getSharedLinks: jest.fn(),
  getSharedLink: jest.fn(),
  getSharedLinkFile: (...args) => mockGetSharedLinkFile(...args),
  backfillSharedLinkFiles: (...args) => mockBackfillSharedLinkFiles(...args),
  getRoleByName: jest.fn(),
}));

const mockGetStrategyFunctions = jest.fn();
jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: (...args) => mockGetStrategyFunctions(...args),
}));
jest.mock('~/server/services/Files/presentation', () => ({
  startPresentationPreview: jest.fn(),
  streamPresentationPreview: jest.fn(),
}));
jest.mock('~/server/utils/files', () => ({
  cleanFileName: (name) => name,
  getContentDisposition: (name, disposition = 'attachment') => `${disposition}; ${name}`,
}));
jest.mock('~/server/middleware/canAccessSharedLink', () => (_req, _res, next) => next());
jest.mock('~/server/middleware/optionalShareFileAuth', () => (_req, _res, next) => next());
jest.mock('~/server/middleware/optionalJwtAuth', () => (_req, _res, next) => next());
jest.mock('~/server/middleware/requireJwtAuth', () => (_req, _res, next) => next());
jest.mock('~/server/middleware/config/app', () => (_req, _res, next) => next());
jest.mock('~/server/services/Config/app', () => ({ getAppConfig: jest.fn() }));

const express = require('express');
const request = require('supertest');
const { Readable } = require('stream');
const { createHash } = require('crypto');
const shareRouter = require('../share');

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const originalEnv = { ...process.env };

const version1 = Buffer.from('item,cost\nLaptops,12\n');
// A later approved output under the same name: same size, other content.
const version2 = Buffer.from('item,cost\nPB-file,99\n');

const storageKey = 'uploads/owner/code-file__data.csv';

function liveRecord(bytes, { release = true } = {}) {
  return {
    file_id: 'code-file',
    filename: 'data.csv',
    filepath: '/api/files/code-file/content',
    storageKey,
    type: 'text/csv',
    source: 's3',
    context: 'execute_code',
    bytes: bytes.length,
    status: 'ready',
    text: bytes.toString('utf8'),
    textFormat: 'text',
    metadata: {
      contentHash: sha256(bytes),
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

const snapshotOf = (bytes, { pinned = true } = {}) => ({
  file_id: 'code-file',
  source: 's3',
  storageKey,
  type: 'text/csv',
  filename: 'data.csv',
  bytes: bytes.length,
  ...(pinned && { releaseContentHash: sha256(bytes) }),
});

let getDownloadStream;
let getDownloadURL;
const storeBytes = (bytes) => {
  getDownloadStream = jest.fn(async () => Readable.from([bytes]));
  getDownloadURL = jest.fn(async () => 'https://bucket.s3.amazonaws.com/signed');
  mockGetStrategyFunctions.mockReturnValue({ getDownloadStream, getDownloadURL });
};

function buildApp(user) {
  const app = express();
  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use('/api/share', shareRouter);
  return app;
}

describe('shared historical research screening', () => {
  const report = {
    conversationId: 'synthetic-conversation',
    text: 'SYNTHETIC-SHARED-REPORT',
    metadata: { classification: 'unclassified', deepResearch: {} },
  };
  beforeEach(() => {
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
    process.env.GUARDRAILS_LEDGER_SECRET = 'synthetic-test-ledger-secret-0123456789';
    mockGetSharedMessages.mockImplementation(async (_id, _resource, options) => {
      // The real model hook receives raw records; public anonymized messages omit metadata.
      await options.beforeRelease([report]);
      return { messages: [{ text: report.text }] };
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
  });
  it('withholds a research snapshot with no authenticated screening context', async () => {
    const response = await request(buildApp()).get('/api/share/synthetic-share');
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain(report.text);
  });
  it('withholds a shared report rejected by the safety service', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({
        decision: 'block',
        findings: [{ policy: 'jailbreak', severity: 'high' }],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: '00000000-0000-4000-8000-000000000021',
        message_key: 'guardrail_blocked',
      }),
    );
    const response = await request(
      buildApp({ id: 'synthetic-user', tenantId: 'synthetic-tenant' }),
    ).get('/api/share/synthetic-share');
    expect(response.status).toBe(422);
    expect(JSON.stringify(response.body)).not.toContain(report.text);
  });
});

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

const FILE_ROUTES = [
  '/api/share/share-1/files/code-file',
  '/api/share/share-1/files/code-file/download',
  '/api/share/share-1/files/code-file/download?direct=true',
  '/api/share/share-1/files/code-file/preview',
];

beforeEach(() => {
  jest.clearAllMocks();
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-share-ledger-secret-0123456789';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('a link that shared version 1 of a code-execution output', () => {
  beforeEach(() => {
    mockGetSharedLinkFile.mockResolvedValue({ file: snapshotOf(version1), hasSnapshots: true });
  });

  it.each(FILE_ROUTES)('refuses %s once version 2 is approved under the same id', async (path) => {
    mockGetFiles.mockResolvedValue([liveRecord(version2)]);
    storeBytes(version2);

    const res = await request(buildApp()).get(path);

    expect(res.status).toBe(404);
    expect(res.headers.location).toBeUndefined();
    expect(res.text).not.toContain('PB-file');
    expect(getDownloadStream).not.toHaveBeenCalled();
    expect(getDownloadURL).not.toHaveBeenCalled();
  });

  it('serves version 1 while it is still the approved content', async () => {
    mockGetFiles.mockResolvedValue([liveRecord(version1)]);
    storeBytes(version1);

    const res = await request(buildApp())
      .get('/api/share/share-1/files/code-file/download')
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.body.equals(version1)).toBe(true);
  });

  it('streams the verified bytes for direct=true instead of a signed URL', async () => {
    mockGetFiles.mockResolvedValue([liveRecord(version1)]);
    storeBytes(version1);

    const res = await request(buildApp())
      .get('/api/share/share-1/files/code-file/download?direct=true')
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.headers.location).toBeUndefined();
    expect(res.body.equals(version1)).toBe(true);
    expect(getDownloadURL).not.toHaveBeenCalled();
  });

  it('refuses a stored object swapped after approval, even at the same size', async () => {
    mockGetFiles.mockResolvedValue([liveRecord(version1)]);
    storeBytes(version2);

    const res = await request(buildApp()).get('/api/share/share-1/files/code-file/download');

    expect(res.status).toBe(404);
    expect(res.text).not.toContain('PB-file');
  });
});

describe('a link shared before snapshots were pinned', () => {
  it.each(FILE_ROUTES)('refuses %s rather than assume the live version', async (path) => {
    mockGetSharedLinkFile.mockResolvedValue({
      file: snapshotOf(version1, { pinned: false }),
      hasSnapshots: true,
    });
    mockGetFiles.mockResolvedValue([liveRecord(version1)]);
    storeBytes(version1);

    const res = await request(buildApp()).get(path);

    expect(res.status).toBe(404);
    expect(getDownloadStream).not.toHaveBeenCalled();
  });
});

describe('outside the release gate', () => {
  it('an uploaded file keeps its signed redirect', async () => {
    mockGetSharedLinkFile.mockResolvedValue({
      file: { ...snapshotOf(version1, { pinned: false }), file_id: 'upload' },
      hasSnapshots: true,
    });
    mockGetFiles.mockResolvedValue([
      {
        ...liveRecord(version1, { release: false }),
        file_id: 'upload',
        context: 'message_attachment',
      },
    ]);
    storeBytes(version1);

    const res = await request(buildApp()).get(
      '/api/share/share-1/files/upload/download?direct=true',
    );

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://bucket.s3.amazonaws.com/signed');
  });

  it('guardrails off serves an unpinned snapshot as before', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    mockGetSharedLinkFile.mockResolvedValue({
      file: snapshotOf(version1, { pinned: false }),
      hasSnapshots: true,
    });
    mockGetFiles.mockResolvedValue([liveRecord(version1, { release: false })]);
    storeBytes(version1);

    const res = await request(buildApp()).get('/api/share/share-1/files/code-file/download');

    expect(res.status).toBe(200);
  });
});

describe('the shared conversation', () => {
  it('does not list withheld code-execution outputs', async () => {
    mockGetSharedMessages.mockResolvedValue({
      shareId: 'share-1',
      messages: [
        {
          messageId: 'm1',
          attachments: [
            { file_id: 'code-file', context: 'execute_code', filename: 'data.csv' },
            { file_id: 'legacy', context: 'execute_code', filename: 'legacy.csv' },
            { file_id: 'upload', context: 'message_attachment', filename: 'notes.txt' },
          ],
        },
      ],
    });
    mockGetFiles.mockResolvedValue([
      liveRecord(version1),
      { ...liveRecord(version1, { release: false }), file_id: 'legacy' },
    ]);

    const res = await request(buildApp()).get('/api/share/share-1');

    expect(res.status).toBe(200);
    expect(res.body.messages[0].attachments.map((attachment) => attachment.file_id)).toEqual([
      'code-file',
      'upload',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('legacy.csv');
    expect(mockGetFiles).toHaveBeenCalledWith(
      { file_id: { $in: ['code-file', 'legacy', 'upload'] }, context: 'execute_code' },
      null,
      { text: 0 },
    );
  });
});
