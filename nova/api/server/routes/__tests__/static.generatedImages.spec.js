/**
 * `/images/` serves stored bytes directly, so the generated-file release gate applies there
 * too: with guardrails on, an image named by a File id is served only while a live record of
 * that id stores exactly that object, and a code-execution image only with a current approval
 * (every legacy one is unapproved; images are never approved by the text screen). Anything
 * else under that naming (an output whose record is gone or expired, a guessed id) is refused
 * from local storage and the Azure fallback, however the request names it. Uploaded images,
 * avatars and other assets are served as before.
 *
 * Real records (in-memory MongoDB), real files on disk; only Azure is a double.
 */

jest.mock('~/config/paths', () => {
  const os = require('os');
  const nodePath = require('path');
  const nodeFs = require('fs');
  return {
    imageOutput: nodeFs.mkdtempSync(nodePath.join(os.tmpdir(), 'nova-static-images-')),
  };
});

const mockGetAzureContainerClient = jest.fn(async () => null);
jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  emitSecurityEvent: jest.fn(async () => undefined),
  getAzureContainerClient: (...args) => mockGetAzureContainerClient(...args),
}));

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { warn: jest.fn(), debug: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { Readable } = require('stream');
const { createHash } = require('crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { imageOutput } = require('~/config/paths');
const { File, Message } = require('~/db/models');
const staticRoute = require('../static');

const USER = '6650f1a2b3c4d5e6f7a8b9c0';
const LEGACY_ID = '0b1c2d3e-4f50-4617-8a9b-0c1d2e3f4a5b';
const APPROVED_ID = '1c2d3e4f-5061-4728-9bac-1d2e3f4a5b6c';
const ORPHAN_ID = '2d3e4f50-6172-4839-acbd-2e3f4a5b6c7d';
const UPLOAD_ID = '3e4f5061-7283-494a-bdce-3f4a5b6c7d8e';
const UNKNOWN_ID = '4f506172-8394-4a5b-8edf-4a5b6c7d8e9f';
const RETAINED_ID = '5a617283-94a5-4b6c-9f0e-5b6c7d8e9fa0';
const STALE_UPLOAD_ID = '6b728394-a5b6-4c7d-8a1f-6c7d8e9fa0b1';
const PENDING_UPLOAD_ID = '7c8394a5-b6c7-4d8e-9b2a-7d8e9fa0b1c2';
const AZURE_UPLOAD_ID = '8d94a5b6-c7d8-4e9f-8c3b-8e9fa0b1c2d3';
const HOUR = 3600 * 1000;

const secretImage = Buffer.from('RIFF-SECRET-legacy-chart-bytes');
const approvedImage = Buffer.from('RIFF-approved-chart-bytes');
const uploadImage = Buffer.from('RIFF-user-upload-photo');
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const originalEnv = { ...process.env };

let mongoServer;

const writeImage = (name, bytes) => {
  fs.mkdirSync(path.join(imageOutput, USER), { recursive: true });
  fs.writeFileSync(path.join(imageOutput, USER, name), bytes);
};

const codeImage = (file_id, extra = {}) => ({
  file_id,
  user: USER,
  filename: 'chart.png',
  filepath: `/images/${USER}/${file_id}.webp`,
  type: 'image/webp',
  source: 'local',
  context: 'execute_code',
  bytes: secretImage.length,
  ...extra,
});

const upload = (file_id, extra = {}) => ({
  file_id,
  user: USER,
  filename: 'photo.webp',
  filepath: `/images/${USER}/${file_id}__photo.webp`,
  type: 'image/webp',
  source: 'local',
  context: 'message_attachment',
  bytes: uploadImage.length,
  ...extra,
});

const mockAzure = (bytes) => {
  const download = jest.fn(async () => ({ readableStreamBody: Readable.from([bytes]) }));
  mockGetAzureContainerClient.mockResolvedValue({
    getBlockBlobClient: jest.fn(() => ({ download })),
  });
  return download;
};

function buildApp() {
  const app = express();
  app.use('/images/', staticRoute);
  return app;
}

function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

const get = (url) => request(buildApp()).get(url).buffer(true).parse(binaryParser);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  writeImage(`${LEGACY_ID}.webp`, secretImage);
  writeImage(`${APPROVED_ID}.webp`, approvedImage);
  writeImage(`${ORPHAN_ID}.webp`, secretImage);
  writeImage(`${UPLOAD_ID}__photo.webp`, uploadImage);
  writeImage(`${UNKNOWN_ID}.webp`, secretImage);
  writeImage(`${UPLOAD_ID}.webp`, secretImage);
  writeImage(`${RETAINED_ID}__photo.webp`, secretImage);
  writeImage(`${STALE_UPLOAD_ID}__photo.webp`, secretImage);
  writeImage(`${PENDING_UPLOAD_ID}__photo.webp`, uploadImage);
  writeImage('avatar-1700000000000.png', uploadImage);
  writeImage('agent-agent_abc123-avatar-1700000000000.png', uploadImage);
  writeImage(`img-${UNKNOWN_ID}.png`, uploadImage);

  await File.create([
    codeImage(LEGACY_ID),
    codeImage(APPROVED_ID, {
      bytes: approvedImage.length,
      metadata: {
        contentHash: sha256(approvedImage),
        guardrailRelease: {
          version: 1,
          contentHash: sha256(approvedImage),
          sourceHash: sha256(approvedImage),
          bytes: approvedImage.length,
          classification: 'unclassified',
          screenedAt: '2026-10-10T00:00:00.000Z',
        },
      },
    }),
    {
      file_id: UPLOAD_ID,
      user: USER,
      filename: 'photo.webp',
      filepath: `/images/${USER}/${UPLOAD_ID}__photo.webp`,
      type: 'image/webp',
      source: 'local',
      context: 'message_attachment',
      bytes: uploadImage.length,
    },
    upload(RETAINED_ID, { expiredAt: new Date(Date.now() - 1000) }),
    upload(STALE_UPLOAD_ID, { expiresAt: new Date(Date.now() - HOUR - 1000) }),
    upload(PENDING_UPLOAD_ID, { expiresAt: new Date(Date.now() + HOUR) }),
    upload(AZURE_UPLOAD_ID, {
      source: 'azure_blob',
      filepath: `/api/files/${AZURE_UPLOAD_ID}/content`,
      storageKey: `images/${USER}/${AZURE_UPLOAD_ID}__cloud.webp`,
    }),
  ]);
  // The orphan's record is gone; the assistant message that showed it remains.
  await Message.create({
    messageId: 'assistant-1',
    conversationId: 'conversation-1',
    user: USER,
    attachments: [{ file_id: ORPHAN_ID, context: 'execute_code', filename: 'chart.png' }],
  });
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  fs.rmSync(imageOutput, { recursive: true, force: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAzureContainerClient.mockResolvedValue(null);
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-static-ledger-secret-0123456789';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('a legacy code-execution image under guardrails', () => {
  const upper = LEGACY_ID.toUpperCase();
  const encoded = LEGACY_ID.replace(/-/g, '%2D');
  it.each([
    ['its known URL', `/images/${USER}/${LEGACY_ID}.webp`],
    ['a cache-busting query string', `/images/${USER}/${LEGACY_ID}.webp?v=1700000000000`],
    ['an upper-case id', `/images/${USER}/${upper}.webp`],
    ['a percent-encoded id', `/images/${USER}/${encoded}.webp`],
    ['an encoded path separator', `/images/${USER}%2F${LEGACY_ID}.webp`],
    ['a dot segment', `/images/${USER}/./${LEGACY_ID}.webp`],
  ])('is refused through %s', async (_name, url) => {
    const res = await get(url);
    expect(res.status).toBe(404);
    expect(res.body.toString()).not.toContain('SECRET');
  });

  it('is refused from the Azure fallback without downloading it', async () => {
    fs.renameSync(
      path.join(imageOutput, USER, `${LEGACY_ID}.webp`),
      path.join(imageOutput, USER, 'moved.bin'),
    );
    const download = jest.fn(async () => ({ readableStreamBody: Readable.from([secretImage]) }));
    mockGetAzureContainerClient.mockResolvedValue({
      getBlockBlobClient: jest.fn(() => ({ download })),
    });
    try {
      const res = await get(`/images/${USER}/${LEGACY_ID}.webp`);
      expect(res.status).toBe(404);
      expect(download).not.toHaveBeenCalled();
    } finally {
      fs.renameSync(
        path.join(imageOutput, USER, 'moved.bin'),
        path.join(imageOutput, USER, `${LEGACY_ID}.webp`),
      );
    }
  });

  it('is served unchanged with guardrails off', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const res = await get(`/images/${USER}/${LEGACY_ID}.webp`);
    expect(res.status).toBe(200);
    expect(res.body.equals(secretImage)).toBe(true);
  });
});

describe('a file-named image without a live record that stores it', () => {
  it('is refused while a saved message attaches it as a code output', async () => {
    const res = await get(`/images/${USER}/${ORPHAN_ID}.webp`);
    expect(res.status).toBe(404);
  });

  const upper = UNKNOWN_ID.toUpperCase();
  const encoded = UNKNOWN_ID.replace(/-/g, '%2D');
  it.each([
    ['its name', `/images/${USER}/${UNKNOWN_ID}.webp`],
    ['a cache-busting query string', `/images/${USER}/${UNKNOWN_ID}.webp?v=1700000000000`],
    ['an upper-case id', `/images/${USER}/${upper}.webp`],
    ['a percent-encoded id', `/images/${USER}/${encoded}.webp`],
    ['an encoded path separator', `/images/${USER}%2F${UNKNOWN_ID}.webp`],
  ])('is refused with neither record nor message, through %s', async (_name, url) => {
    const res = await get(url);
    expect(res.status).toBe(404);
    expect(res.body.toString()).not.toContain('SECRET');
  });

  it('is refused from the Azure fallback without downloading it', async () => {
    const download = mockAzure(secretImage);
    const res = await get(`/images/${USER}/${UNKNOWN_ID}__elsewhere.webp`);
    expect(res.status).toBe(404);
    expect(download).not.toHaveBeenCalled();
  });

  it('is refused past its retention deadline, before the sweep removes the record', async () => {
    const res = await get(`/images/${USER}/${RETAINED_ID}__photo.webp`);
    expect(res.status).toBe(404);
    expect(res.body.toString()).not.toContain('SECRET');
  });

  it('is refused past its upload TTL, before MongoDB removes the record', async () => {
    const res = await get(`/images/${USER}/${STALE_UPLOAD_ID}__photo.webp`);
    expect(res.status).toBe(404);
  });

  it('is not released by a record of the same id stored under another name', async () => {
    const res = await get(`/images/${USER}/${UPLOAD_ID}.webp`);
    expect(res.status).toBe(404);
    expect(res.body.toString()).not.toContain('SECRET');
  });

  it('is not released by another user path naming the record', async () => {
    fs.mkdirSync(path.join(imageOutput, 'someone-else'), { recursive: true });
    fs.writeFileSync(
      path.join(imageOutput, 'someone-else', `${UPLOAD_ID}__photo.webp`),
      secretImage,
    );
    const res = await get(`/images/someone-else/${UPLOAD_ID}__photo.webp`);
    expect(res.status).toBe(404);
  });

  it('is served unchanged with guardrails off', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const res = await get(`/images/${USER}/${UNKNOWN_ID}.webp`);
    expect(res.status).toBe(200);
  });
});

describe('an approved code-execution image', () => {
  it('is served when its bytes are the approved ones', async () => {
    const res = await get(`/images/${USER}/${APPROVED_ID}.webp`);
    expect(res.status).toBe(200);
    expect(res.body.equals(approvedImage)).toBe(true);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('is refused when the stored object was replaced', async () => {
    const file = path.join(imageOutput, USER, `${APPROVED_ID}.webp`);
    fs.writeFileSync(file, Buffer.from('RIFF-SECRET--chart-bytes'));
    try {
      const res = await get(`/images/${USER}/${APPROVED_ID}.webp`);
      expect(res.status).toBe(404);
      expect(res.body.toString()).not.toContain('SECRET');
    } finally {
      fs.writeFileSync(file, approvedImage);
    }
  });
});

describe('other images', () => {
  it('serves an uploaded image', async () => {
    const res = await get(`/images/${USER}/${UPLOAD_ID}__photo.webp`);
    expect(res.status).toBe(200);
    expect(res.body.equals(uploadImage)).toBe(true);
  });

  it('serves an avatar', async () => {
    const res = await get(`/images/${USER}/avatar-1700000000000.png`);
    expect(res.status).toBe(200);
  });

  it('serves an upload whose record is still pending', async () => {
    const res = await get(`/images/${USER}/${PENDING_UPLOAD_ID}__photo.webp`);
    expect(res.status).toBe(200);
  });

  it.each([
    ['an agent avatar', 'agent-agent_abc123-avatar-1700000000000.png'],
    ['an unrecorded generated asset', `img-${UNKNOWN_ID}.png`],
  ])('serves %s', async (_name, name) => {
    const res = await get(`/images/${USER}/${name}`);
    expect(res.status).toBe(200);
    expect(res.body.equals(uploadImage)).toBe(true);
  });

  it('streams an uploaded image from the Azure fallback by its blob key', async () => {
    mockAzure(uploadImage);
    const res = await get(`/images/${USER}/${AZURE_UPLOAD_ID}__cloud.webp`);
    expect(res.status).toBe(200);
    expect(res.body.equals(uploadImage)).toBe(true);
  });
});

/**
 * An output produced while screening was off for its classification was never screened. The
 * static route serves it only to its owner's verified, active session, whether or not
 * `secureImageLinks` authenticates `/images/` (this app mounts no image-link validator).
 */
describe('a code-execution image produced while screening was off', () => {
  const jwt = require('jsonwebtoken');
  const { createSession } = require('~/models');
  const ProtectedBConfig = require('~/models/ProtectedBConfig');
  const UNSCREENED_ID = '9ea5b6c7-d8e9-4fa0-8d4c-9fa0b1c2d3e4';
  const OTHER_USER = '6650f1a2b3c4d5e6f7a8b9c1';
  const unscreenedImage = Buffer.from('RIFF-SECRET-unscreened-chart');
  const url = `/images/${USER}/${UNSCREENED_ID}.webp`;

  const storeSwitch = (guardrailsEnabledByClassification) =>
    jest.spyOn(ProtectedBConfig, 'findOne').mockReturnValue({
      lean: jest.fn().mockResolvedValue({ guardrailsEnabledByClassification }),
    });
  const sessionCookie = async (userId) => {
    const { refreshToken } = await createSession(userId);
    return `refreshToken=${refreshToken}`;
  };
  const getWith = (cookie) => {
    const req = request(buildApp()).get(url);
    if (cookie) {
      req.set('Cookie', cookie);
    }
    return req.buffer(true).parse(binaryParser);
  };

  beforeAll(async () => {
    writeImage(`${UNSCREENED_ID}.webp`, unscreenedImage);
    await File.create(
      codeImage(UNSCREENED_ID, {
        bytes: unscreenedImage.length,
        metadata: {
          contentHash: sha256(unscreenedImage),
          chatClassification: 'unclassified',
          guardrailUnscreened: {
            version: 1,
            contentHash: sha256(unscreenedImage),
            sourceHash: sha256(unscreenedImage),
            bytes: unscreenedImage.length,
            classification: 'unclassified',
            reason: 'screening_disabled',
            recordedAt: '2026-11-20T00:00:00.000Z',
          },
        },
      }),
    );
  });

  beforeEach(() => {
    process.env.JWT_REFRESH_SECRET = 'synthetic-static-refresh-secret';
    storeSwitch({ unclassified: false, protected_b: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is refused without authentication', async () => {
    const res = await getWith(null);
    expect(res.status).toBe(404);
    expect(res.body.toString()).not.toContain('SECRET');
  });

  it("is refused to another user's active session", async () => {
    const res = await getWith(await sessionCookie(OTHER_USER));
    expect(res.status).toBe(404);
    expect(res.body.toString()).not.toContain('SECRET');
  });

  it('is refused to a forged token naming the owner', async () => {
    const forged = jwt.sign({ id: USER }, 'not-the-refresh-secret', { expiresIn: 600 });
    const res = await getWith(`refreshToken=${forged}`);
    expect(res.status).toBe(404);
  });

  it('is refused to a signed token whose session is not active', async () => {
    const orphan = jwt.sign({ id: USER }, process.env.JWT_REFRESH_SECRET, { expiresIn: 600 });
    const res = await getWith(`refreshToken=${orphan}`);
    expect(res.status).toBe(404);
  });

  it("is served to its owner's active session while screening stays off", async () => {
    const res = await getWith(await sessionCookie(USER));
    expect(res.status).toBe(200);
    expect(res.body.equals(unscreenedImage)).toBe(true);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('is refused to its owner once screening is back on', async () => {
    jest.restoreAllMocks();
    storeSwitch({ unclassified: true, protected_b: true });
    const res = await getWith(await sessionCookie(USER));
    expect(res.status).toBe(404);
  });
});
