jest.mock('uuid', () => ({ v4: jest.fn() }));

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock('@librechat/api', () => ({
  parseText: jest.fn(),
  sanitizeFilename: jest.fn((n) => n),
}));

jest.mock('~/models', () => ({
  createFile: jest.fn(),
}));

jest.mock('~/models/Agent', () => ({
  addAgentResourceFile: jest.fn().mockResolvedValue({}),
}));

jest.mock('./extract', () => ({
  extractMsgLeaves: jest.fn(),
}));

const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const { v4 } = require('uuid');
const { parseText } = require('@librechat/api');
const { createFile } = require('~/models');
const { addAgentResourceFile } = require('~/models/Agent');
const { extractMsgLeaves } = require('./extract');
const {
  isOutlookMsgFile,
  shouldRegisterMsgLeafWithAgent,
  processOutlookMsgAgentUpload,
} = require('./process');

const makeReq = (overrides = {}) => ({
  user: { id: 'user-123' },
  body: { model: 'gpt-4o' },
  file: {
    fieldname: 'file',
    originalname: 'Test complex email.msg',
    mimetype: 'application/vnd.ms-outlook',
    size: 1234,
    path: path.join(os.tmpdir(), 'agentic-rag-msg-test.msg'),
  },
  ...overrides,
});

describe('isOutlookMsgFile', () => {
  it('detects by mimetype', () => {
    expect(isOutlookMsgFile({ mimetype: 'application/vnd.ms-outlook' })).toBe(true);
  });

  it('detects by extension', () => {
    expect(isOutlookMsgFile({ originalname: 'something.MSG' })).toBe(true);
  });

  it('rejects unrelated files', () => {
    expect(isOutlookMsgFile({ mimetype: 'application/pdf', originalname: 'a.pdf' })).toBe(false);
  });

  it('handles missing file gracefully', () => {
    expect(isOutlookMsgFile(null)).toBe(false);
  });
});

describe('shouldRegisterMsgLeafWithAgent', () => {
  it.each(['file_search', 'context'])(
    'does not register %s message attachments on the agent',
    (toolResource) => {
      expect(
        shouldRegisterMsgLeafWithAgent({
          messageAttachment: true,
          agent_id: 'agent-1',
          tool_resource: toolResource,
        }),
      ).toBe(false);
    },
  );

  it.each(['file_search', 'context'])(
    'allows explicit %s agent-resource uploads',
    (toolResource) => {
      expect(
        shouldRegisterMsgLeafWithAgent({
          messageAttachment: false,
          agent_id: 'agent-1',
          tool_resource: toolResource,
        }),
      ).toBe(true);
    },
  );

  it('requires an agent and tool resource for agent-resource uploads', () => {
    expect(
      shouldRegisterMsgLeafWithAgent({
        messageAttachment: false,
        agent_id: 'agent-1',
      }),
    ).toBe(false);
    expect(
      shouldRegisterMsgLeafWithAgent({
        messageAttachment: false,
        tool_resource: 'file_search',
      }),
    ).toBe(false);
  });
});

describe('processOutlookMsgAgentUpload', () => {
  let req;

  beforeEach(async () => {
    jest.clearAllMocks();
    let counter = 0;
    v4.mockImplementation(() => `child-${++counter}`);
    parseText.mockReset();
    createFile.mockImplementation(async (info) => ({ ...info }));
    req = makeReq();
    // Touch the parent .msg path so destDir resolution works (the orchestrator writes
    // attachment temp files alongside it).
    await fs.mkdir(path.dirname(req.file.path), { recursive: true });
    await fs.writeFile(req.file.path, 'fake-msg');
  });

  afterEach(async () => {
    try {
      await fs.unlink(req.file.path);
    } catch {
      /* ignore */
    }
  });

  const setLeaves = (children) => {
    extractMsgLeaves.mockResolvedValue({
      parent: {
        kind: 'message',
        subject: 'Test complex email',
        text: 'Subject: Test complex email\n\nBody content.',
        breadcrumbs: ['Test complex email'],
        depth: 0,
      },
      children,
    });
  };

  it('persists a parent record + one record per child leaf', async () => {
    const pdfBuffer = Buffer.from('PDF-BYTES');
    const docxBuffer = Buffer.from('DOCX-BYTES');
    setLeaves([
      {
        kind: 'message',
        subject: 'Embedded forward',
        text: 'Subject: Embedded forward\n\nForward body',
        breadcrumbs: ['Test complex email', 'Embedded forward'],
        depth: 1,
      },
      {
        kind: 'attachment',
        filename: 'manual.pdf',
        mimetype: 'application/pdf',
        buffer: pdfBuffer,
        breadcrumbs: ['Test complex email', 'Embedded forward', 'manual.pdf'],
        depth: 2,
      },
      {
        kind: 'attachment',
        filename: 'web_sample.docx',
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: docxBuffer,
        breadcrumbs: ['Test complex email', 'Embedded forward', 'web_sample.docx'],
        depth: 2,
      },
    ]);
    parseText.mockImplementation(async ({ file }) => {
      if (file.originalname === 'manual.pdf') {
        return { text: 'PDF text content', bytes: 16, source: 'text' };
      }
      if (file.originalname === 'web_sample.docx') {
        return { text: 'DOCX text content', bytes: 17, source: 'text' };
      }
      return { text: '', bytes: 0, source: 'text' };
    });

    const result = await processOutlookMsgAgentUpload({
      req,
      metadata: {
        file_id: 'parent-file-id',
        agent_id: 'agent-1',
        tool_resource: 'context',
        message_file: false,
      },
      classificationMetadata: { detectedClassification: 'unclassified' },
    });

    expect(result.attemptedChildren).toBe(3);
    expect(result.children).toHaveLength(3);
    expect(createFile).toHaveBeenCalledTimes(4); // parent + 3 children

    const calls = createFile.mock.calls.map((c) => c[0]);
    const parentCall = calls.find((c) => c.file_id === 'parent-file-id');
    expect(parentCall).toMatchObject({
      filename: 'Test complex email.msg',
      type: 'application/vnd.ms-outlook',
      source: 'text',
      context: 'agents',
    });
    expect(parentCall.metadata).toMatchObject({
      msgKind: 'msg_root',
      msgBreadcrumbs: 'Test complex email',
    });

    const messageChild = calls.find((c) => c.filename === 'Embedded forward.msg.txt');
    expect(messageChild).toMatchObject({ type: 'text/plain' });
    expect(messageChild.metadata.msgKind).toBe('message');
    expect(messageChild.metadata.parentMsgFileId).toBe('parent-file-id');

    const pdfChild = calls.find((c) => c.filename === 'manual.pdf');
    expect(pdfChild).toMatchObject({
      type: 'application/pdf',
      text: 'PDF text content',
    });
    expect(pdfChild.metadata).toMatchObject({
      msgKind: 'attachment',
      parentMsgFileId: 'parent-file-id',
      msgBreadcrumbs: 'Test complex email > Embedded forward > manual.pdf',
    });

    const docxChild = calls.find((c) => c.filename === 'web_sample.docx');
    expect(docxChild.text).toBe('DOCX text content');

    expect(addAgentResourceFile).toHaveBeenCalledTimes(4);
    const registeredFileIds = addAgentResourceFile.mock.calls.map((c) => c[0].file_id);
    expect(registeredFileIds).toContain('parent-file-id');
    expect(registeredFileIds).toEqual(
      expect.arrayContaining([messageChild.file_id, pdfChild.file_id, docxChild.file_id]),
    );
  });

  it('inserts a placeholder text when parseText fails for an attachment', async () => {
    setLeaves([
      {
        kind: 'attachment',
        filename: 'mystery.bin',
        mimetype: 'application/octet-stream',
        buffer: Buffer.from('zzz'),
        breadcrumbs: ['Root', 'mystery.bin'],
        depth: 1,
      },
    ]);
    parseText.mockRejectedValue(new Error('unsupported type'));

    const result = await processOutlookMsgAgentUpload({
      req,
      metadata: {
        file_id: 'parent-file-id',
        agent_id: 'agent-1',
        tool_resource: 'context',
        message_file: false,
      },
    });
    expect(result.children).toHaveLength(1);
    const childCall = createFile.mock.calls.find((c) => c[0].file_id === 'child-1');
    expect(childCall[0].text).toMatch(/Automatic text extraction is not available/);
    expect(childCall[0].filename).toBe('mystery.bin');
  });

  it('skips agent-resource registration for message attachments without a tool resource', async () => {
    setLeaves([]);
    await processOutlookMsgAgentUpload({
      req,
      metadata: {
        file_id: 'parent-file-id',
        message_file: true,
      },
    });
    expect(addAgentResourceFile).not.toHaveBeenCalled();
    const parentCall = createFile.mock.calls[0][0];
    expect(parentCall.context).toBe('message_attachment');
  });

  it.each(['file_search', 'context'])(
    'does not register message attachments with agent when %s tool_resource is set',
    async (toolResource) => {
      setLeaves([
        {
          kind: 'attachment',
          filename: 'doc.pdf',
          mimetype: 'application/pdf',
          buffer: Buffer.from('PDF'),
          breadcrumbs: ['Root', 'doc.pdf'],
          depth: 1,
        },
      ]);
      parseText.mockResolvedValue({ text: 'pdf text', bytes: 8, source: 'text' });

      await processOutlookMsgAgentUpload({
        req,
        metadata: {
          file_id: 'parent-file-id',
          agent_id: 'agent-1',
          tool_resource: toolResource,
          message_file: true,
        },
      });

      expect(addAgentResourceFile).not.toHaveBeenCalled();
      const calls = createFile.mock.calls.map((c) => c[0]);
      expect(calls).toHaveLength(2);
      expect(calls.every((file) => file.context === 'message_attachment')).toBe(true);
    },
  );

  it('continues processing remaining attachments when one fails to write to disk', async () => {
    setLeaves([
      {
        kind: 'attachment',
        filename: 'good.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('OK'),
        breadcrumbs: ['Root', 'good.pdf'],
        depth: 1,
      },
      {
        kind: 'attachment',
        filename: 'bad.pdf',
        mimetype: 'application/pdf',
        // Triggers Buffer.byteLength failure inside writeTempBuffer when fs.writeFile is mocked
        // to reject for this specific name.
        buffer: Buffer.from('BAD'),
        breadcrumbs: ['Root', 'bad.pdf'],
        depth: 1,
      },
    ]);
    parseText.mockResolvedValue({ text: 'extracted', bytes: 9, source: 'text' });

    // Spy on fs.writeFile to fail for the second attachment but keep the first working.
    const realWriteFile = fs.writeFile;
    const writeSpy = jest.spyOn(fs, 'writeFile').mockImplementation(async (p, data) => {
      if (typeof p === 'string' && p.endsWith('bad.pdf')) {
        throw new Error('disk full');
      }
      return realWriteFile.call(fs, p, data);
    });

    try {
      const result = await processOutlookMsgAgentUpload({
        req,
        metadata: {
          file_id: 'parent-file-id',
          agent_id: 'agent-1',
          tool_resource: 'context',
          message_file: false,
        },
      });
      expect(result.attemptedChildren).toBe(2);
      expect(result.children).toHaveLength(1);
      expect(result.children[0].filename).toBe('good.pdf');
    } finally {
      writeSpy.mockRestore();
    }
  });
});
