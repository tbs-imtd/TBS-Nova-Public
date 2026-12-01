jest.mock('@kenjiuno/msgreader', () => {
  return {
    __esModule: true,
    default: jest.fn(),
  };
});

jest.mock('fs', () => ({
  promises: { readFile: jest.fn() },
}));

const fs = require('fs');
const MsgReader = require('@kenjiuno/msgreader').default;
const {
  extractMsgLeaves,
  walkMessage,
  buildBodyText,
  isEmbeddedMessage,
} = require('./extract');

const makeAttachment = (overrides) => ({
  fileName: 'attachment.bin',
  ...overrides,
});

describe('isEmbeddedMessage', () => {
  it('returns true when innerMsgContent is true', () => {
    expect(isEmbeddedMessage({ innerMsgContent: true })).toBe(true);
  });

  it('returns true when filename ends with .msg', () => {
    expect(isEmbeddedMessage({ fileName: 'forwarded.MSG' })).toBe(true);
  });

  it('returns false for binary attachments', () => {
    expect(isEmbeddedMessage({ fileName: 'file.pdf' })).toBe(false);
  });

  it('returns false for null/undefined', () => {
    expect(isEmbeddedMessage(null)).toBe(false);
    expect(isEmbeddedMessage(undefined)).toBe(false);
  });
});

describe('buildBodyText', () => {
  it('renders headers and body together', () => {
    const text = buildBodyText({
      subject: 'Hi there',
      senderName: 'Alice',
      senderEmail: 'alice@example.com',
      recipients: [{ recipType: 'to', name: 'Bob', email: 'bob@example.com' }],
      clientSubmitTime: 'Mon, 01 Jan 2025 12:00:00 GMT',
      body: 'Hello world',
    });
    expect(text).toContain('Subject: Hi there');
    expect(text).toContain('From: Alice <alice@example.com>');
    expect(text).toContain('To: Bob <bob@example.com>');
    expect(text).toContain('Date: Mon, 01 Jan 2025 12:00:00 GMT');
    expect(text).toContain('Hello world');
  });

  it('omits empty header fields', () => {
    const text = buildBodyText({ subject: 'Solo', body: 'Just body' });
    expect(text).toContain('Subject: Solo');
    expect(text).toContain('Just body');
    expect(text).not.toContain('From:');
    expect(text).not.toContain('To:');
  });
});

describe('walkMessage', () => {
  const makeReader = (attachmentBytes = {}) => ({
    getAttachment: jest.fn((att) => {
      const data = attachmentBytes[att.fileName];
      if (data == null) return null;
      return { fileName: att.fileName, content: Buffer.from(data) };
    }),
  });

  it('returns a single parent leaf for a message with no attachments', () => {
    const parsed = {
      subject: 'Greetings',
      body: 'Hi!',
      attachments: [],
    };
    const reader = makeReader();
    const { parent, children } = walkMessage(parsed, reader);
    expect(parent.kind).toBe('message');
    expect(parent.subject).toBe('Greetings');
    expect(parent.text).toContain('Subject: Greetings');
    expect(parent.text).toContain('Hi!');
    expect(parent.depth).toBe(0);
    expect(children).toEqual([]);
  });

  it('emits a child leaf for each binary attachment', () => {
    const parsed = {
      subject: 'With attachments',
      body: 'See attached.',
      attachments: [
        makeAttachment({ fileName: 'doc.pdf' }),
        makeAttachment({ fileName: 'sheet.xlsx' }),
      ],
    };
    const reader = makeReader({ 'doc.pdf': 'PDF', 'sheet.xlsx': 'XLSX' });
    const { parent, children } = walkMessage(parsed, reader);
    expect(parent.depth).toBe(0);
    expect(children).toHaveLength(2);
    expect(children[0]).toMatchObject({
      kind: 'attachment',
      filename: 'doc.pdf',
      mimetype: 'application/pdf',
      depth: 1,
      breadcrumbs: ['With attachments', 'doc.pdf'],
    });
    expect(children[0].buffer.toString()).toBe('PDF');
    expect(children[1].mimetype).toMatch(/spreadsheetml/);
  });

  it('recurses into embedded messages and includes their attachments', () => {
    const innerInner = {
      subject: 'Innermost',
      body: 'leaf',
      attachments: [makeAttachment({ fileName: 'leaf.txt' })],
    };
    const inner = {
      subject: 'Embedded',
      body: 'inner body',
      attachments: [
        makeAttachment({ fileName: 'inner.pdf' }),
        makeAttachment({ fileName: 'forwarded.msg', innerMsgContent: true, innerMsgContentFields: innerInner }),
      ],
    };
    const parsed = {
      subject: 'Outer',
      body: 'outer body',
      attachments: [
        makeAttachment({ fileName: 'top.pdf' }),
        makeAttachment({ fileName: 'embedded.msg', innerMsgContent: true, innerMsgContentFields: inner }),
      ],
    };
    const reader = makeReader({
      'top.pdf': 'TOP',
      'inner.pdf': 'INNER',
      'leaf.txt': 'LEAF',
    });
    const { parent, children } = walkMessage(parsed, reader);
    expect(parent.subject).toBe('Outer');
    const messageLeaves = children.filter((c) => c.kind === 'message');
    const attachmentLeaves = children.filter((c) => c.kind === 'attachment');
    expect(messageLeaves.map((m) => m.subject)).toEqual(['Embedded', 'Innermost']);
    expect(attachmentLeaves.map((a) => a.filename)).toEqual([
      'top.pdf',
      'inner.pdf',
      'leaf.txt',
    ]);
    const innerLeaf = attachmentLeaves.find((a) => a.filename === 'inner.pdf');
    expect(innerLeaf.breadcrumbs).toEqual(['Outer', 'embedded.msg', 'inner.pdf']);
    expect(innerLeaf.depth).toBe(2);
    const deepest = attachmentLeaves.find((a) => a.filename === 'leaf.txt');
    expect(deepest.depth).toBe(3);
  });

  it('respects maxDepth and stops recursing past the limit', () => {
    const inner = {
      subject: 'Too deep',
      body: 'deep',
      attachments: [makeAttachment({ fileName: 'deep.pdf' })],
    };
    const parsed = {
      subject: 'Top',
      body: '',
      attachments: [
        makeAttachment({
          fileName: 'forwarded.msg',
          innerMsgContent: true,
          innerMsgContentFields: inner,
        }),
      ],
    };
    const reader = makeReader({ 'deep.pdf': 'DEEP' });
    const { children } = walkMessage(parsed, reader, { maxDepth: 0 });
    // Top-level walk emits the embedded-message leaf at depth 1, but we stop before
    // descending into its attachments (which would be depth 2).
    const messageLeaves = children.filter((c) => c.kind === 'message');
    const attachmentLeaves = children.filter((c) => c.kind === 'attachment');
    expect(messageLeaves).toHaveLength(1);
    expect(attachmentLeaves).toHaveLength(0);
  });

  it('falls back to a placeholder leaf when an embedded msg has no parsed fields', () => {
    const parsed = {
      subject: 'Outer',
      body: '',
      attachments: [
        makeAttachment({
          fileName: 'unknown.msg',
          innerMsgContent: true,
        }),
      ],
    };
    const reader = makeReader();
    const { children } = walkMessage(parsed, reader);
    expect(children).toHaveLength(1);
    expect(children[0]).toMatchObject({
      kind: 'message',
      subject: 'unknown.msg',
    });
    expect(children[0].text).toMatch(/full body could not be extracted/);
  });
});

describe('extractMsgLeaves', () => {
  beforeEach(() => {
    fs.promises.readFile.mockReset();
    MsgReader.mockReset();
  });

  it('reads the file and walks the parsed message', async () => {
    fs.promises.readFile.mockResolvedValue(Buffer.from('FAKE'));
    const reader = {
      getFileData: jest.fn(() => ({
        subject: 'Hello',
        body: 'world',
        attachments: [],
      })),
      getAttachment: jest.fn(),
    };
    MsgReader.mockImplementation(() => reader);
    const { parent, children } = await extractMsgLeaves('/tmp/x.msg');
    expect(fs.promises.readFile).toHaveBeenCalledWith('/tmp/x.msg');
    expect(MsgReader).toHaveBeenCalled();
    expect(parent.subject).toBe('Hello');
    expect(children).toEqual([]);
  });

  it('throws when the parser returns nothing usable', async () => {
    fs.promises.readFile.mockResolvedValue(Buffer.from('FAKE'));
    const reader = { getFileData: jest.fn(() => null), getAttachment: jest.fn() };
    MsgReader.mockImplementation(() => reader);
    await expect(extractMsgLeaves('/tmp/bad.msg')).rejects.toThrow(/Failed to parse/);
  });
});
