const fs = require('fs').promises;
const path = require('path');
const mime = require('mime');
const msgReaderModule = require('@kenjiuno/msgreader');
const MsgReader = msgReaderModule.default || msgReaderModule;

const MAX_DEPTH = 5;

const sanitizeForFilesystem = (name) => {
  if (!name) return '';
  return String(name)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]+/g, '_')
    .trim();
};

const headerLines = (parsed) => {
  const lines = [];
  if (parsed.subject) lines.push(`Subject: ${parsed.subject}`);
  if (parsed.senderName || parsed.senderEmail) {
    const name = parsed.senderName || '';
    const email = parsed.senderEmail ? `<${parsed.senderEmail}>` : '';
    lines.push(`From: ${[name, email].filter(Boolean).join(' ').trim()}`);
  }
  const recipientsBy = (type) =>
    (parsed.recipients || [])
      .filter((r) => (r.recipType || 'to') === type)
      .map((r) => {
        const n = r.name || '';
        const e = r.email ? `<${r.email}>` : '';
        return [n, e].filter(Boolean).join(' ').trim();
      })
      .filter(Boolean);
  const to = recipientsBy('to');
  const cc = recipientsBy('cc');
  const bcc = recipientsBy('bcc');
  if (to.length) lines.push(`To: ${to.join(', ')}`);
  if (cc.length) lines.push(`Cc: ${cc.join(', ')}`);
  if (bcc.length) lines.push(`Bcc: ${bcc.join(', ')}`);
  if (parsed.clientSubmitTime) lines.push(`Date: ${parsed.clientSubmitTime}`);
  return lines;
};

const buildBodyText = (parsed) => {
  const segments = [];
  segments.push(headerLines(parsed).join('\n'));
  segments.push('');
  if (parsed.body) {
    segments.push(String(parsed.body).trim());
  }
  return segments.join('\n').replace(/\r\n/g, '\n').trim();
};

const guessAttachmentMimeType = (filename, fallback) => {
  if (filename) {
    const m = mime.getType(filename);
    if (m) return m;
  }
  return fallback || 'application/octet-stream';
};

const attachmentDisplayName = (att, index) => {
  const candidate =
    att.fileName ||
    att.displayName ||
    att.fileNameShort ||
    `attachment_${index + 1}`;
  return sanitizeForFilesystem(candidate) || `attachment_${index + 1}`;
};

const isEmbeddedMessage = (att) => {
  if (!att) return false;
  if (att.innerMsgContent === true || att.innerMsgContentHandle != null) return true;
  if (att.dataType === 'msg') return true;
  if (att.fileName && /\.msg$/i.test(att.fileName)) return true;
  return false;
};

/**
 * Recursively walk an MsgReader-parsed message and emit leaf records.
 * Each leaf is one of:
 *   { kind: 'message', subject, text, breadcrumbs, depth }
 *   { kind: 'attachment', filename, mimetype, buffer, breadcrumbs, depth }
 *
 * @param {object} parsed - Result of `MsgReader.getFileData()` (the root message)
 * @param {object} reader - MsgReader instance (used to read attachment bytes lazily)
 * @param {object} [options]
 * @param {number} [options.maxDepth=MAX_DEPTH]
 * @returns {{ parent: object, children: object[] }}
 */
function walkMessage(parsed, reader, options = {}) {
  const maxDepth = options.maxDepth ?? MAX_DEPTH;
  const children = [];

  const subject = parsed.subject || '(no subject)';
  const rootBreadcrumbs = [subject];

  const parent = {
    kind: 'message',
    subject,
    text: buildBodyText(parsed),
    breadcrumbs: rootBreadcrumbs,
    depth: 0,
  };

  const walkInner = (node, getAttachmentBytes, breadcrumbs, depth) => {
    if (depth > maxDepth) return;
    const attachments = node.attachments || [];
    attachments.forEach((att, i) => {
      const displayName = attachmentDisplayName(att, i);
      const childBreadcrumbs = [...breadcrumbs, displayName];

      if (isEmbeddedMessage(att)) {
        // msgreader exposes embedded messages via `innerMsgContentFields` (parsed FieldsData
        // identical in shape to the root message). Recurse into it for nested attachments.
        const inner = att.innerMsgContentFields;
        if (inner && typeof inner === 'object') {
          children.push({
            kind: 'message',
            subject: inner.subject || displayName,
            text: buildBodyText(inner),
            breadcrumbs: childBreadcrumbs,
            depth: depth + 1,
          });
          walkInner(inner, getAttachmentBytes, childBreadcrumbs, depth + 1);
        } else {
          children.push({
            kind: 'message',
            subject: displayName,
            text: `Embedded message: ${displayName}\n(full body could not be extracted)`,
            breadcrumbs: childBreadcrumbs,
            depth: depth + 1,
          });
        }
        return;
      }

      const data = getAttachmentBytes(att);
      if (!data || !data.content) return;
      const buffer = Buffer.isBuffer(data.content) ? data.content : Buffer.from(data.content);
      const filename = sanitizeForFilesystem(data.fileName || displayName);
      const mimetype = guessAttachmentMimeType(filename, att.mimeType);
      children.push({
        kind: 'attachment',
        filename,
        mimetype,
        buffer,
        breadcrumbs: childBreadcrumbs,
        depth: depth + 1,
      });
    });
  };

  walkInner(parsed, (att) => reader.getAttachment(att), rootBreadcrumbs, 0);

  return { parent, children };
}

/**
 * Parse a .msg file at `filepath` and return its leaves.
 *
 * @param {string} filepath
 * @param {object} [options]
 * @param {number} [options.maxDepth=MAX_DEPTH]
 * @returns {Promise<{ parent: object, children: object[] }>}
 */
async function extractMsgLeaves(filepath, options = {}) {
  const buffer = await fs.readFile(filepath);
  const reader = new MsgReader(buffer);
  const parsed = reader.getFileData();
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`Failed to parse .msg file at ${path.basename(filepath)}`);
  }
  return walkMessage(parsed, reader, options);
}

module.exports = {
  extractMsgLeaves,
  walkMessage,
  buildBodyText,
  isEmbeddedMessage,
  attachmentDisplayName,
  MAX_DEPTH,
};
