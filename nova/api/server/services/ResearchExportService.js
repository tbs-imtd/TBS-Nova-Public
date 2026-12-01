const JSZip = require('jszip');
const { buildResearchMarkdown } = require('~/server/services/ResearchService');

const EXPORT_FORMATS = {
  md: {
    extension: 'md',
    contentType: 'text/markdown; charset=utf-8',
  },
  markdown: {
    extension: 'md',
    contentType: 'text/markdown; charset=utf-8',
  },
  docx: {
    extension: 'docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  word: {
    extension: 'docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  pdf: {
    extension: 'pdf',
    contentType: 'application/pdf',
  },
};

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const PAGE_MARGIN = 50;
const PDF_FONT_SIZE = 10;
const PDF_LINE_HEIGHT = 13;
const PDF_LINES_PER_PAGE = 51;
const PDF_WRAP_LENGTH = 96;

function createExportError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeFormat(format) {
  const normalized = String(format || '').toLowerCase();
  const details = EXPORT_FORMATS[normalized];
  if (!details) {
    throw createExportError('Unsupported Deep Research export format.', 400);
  }
  return details;
}

function getRunMarkdown(run) {
  if (!run) {
    throw createExportError('Deep Research run not found.', 404);
  }
  if (run.status !== 'completed' || !run.result) {
    throw createExportError('Deep Research report is not ready for export.', 409);
  }
  if (typeof run.result.markdown === 'string' && run.result.markdown.trim()) {
    return run.result.markdown;
  }
  return buildResearchMarkdown(run.result);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripMarkdownLinks(value) {
  return value.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
}

function normalizeMarkdownLine(line) {
  return stripMarkdownLinks(line)
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*]\s+/, '• ')
    .replace(/^\d+\.\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .trimEnd();
}

function createDocxParagraph(line) {
  const trimmed = line.trim();
  const heading = /^#{1,6}\s+/.test(trimmed);
  const text = normalizeMarkdownLine(line);
  if (!text) {
    return '<w:p/>';
  }

  const bold = heading ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:p><w:r>${bold}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

async function createDocxBuffer(markdown) {
  const zip = new JSZip();
  const paragraphs = markdown.split(/\r?\n/).map(createDocxParagraph).join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file('word/document.xml', documentXml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function normalizePdfText(value) {
  const normalized = stripMarkdownLinks(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');

  return [...normalized]
    .map((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 126)
        ? character
        : '?';
    })
    .join('');
}

function wrapLine(line, maxLength) {
  if (!line) {
    return [''];
  }

  const wrapped = [];
  let current = '';
  for (const word of line.split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxLength) {
      current = next;
      continue;
    }
    if (current) {
      wrapped.push(current);
    }
    current = word;
  }
  if (current) {
    wrapped.push(current);
  }
  return wrapped.length > 0 ? wrapped : [''];
}

function getPdfLines(markdown) {
  return normalizePdfText(markdown)
    .split(/\r?\n/)
    .flatMap((line) => wrapLine(normalizeMarkdownLine(line), PDF_WRAP_LENGTH));
}

function escapePdfString(value) {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function chunkLines(lines) {
  const chunks = [];
  for (let index = 0; index < lines.length; index += PDF_LINES_PER_PAGE) {
    chunks.push(lines.slice(index, index + PDF_LINES_PER_PAGE));
  }
  return chunks.length > 0 ? chunks : [[]];
}

function createPdfContent(lines) {
  const renderedLines = lines
    .map((line) => (line ? `(${escapePdfString(line)}) Tj` : '() Tj'))
    .join('\nT*\n');
  return `BT
/F1 ${PDF_FONT_SIZE} Tf
${PAGE_MARGIN} ${PAGE_HEIGHT - PAGE_MARGIN} Td
${PDF_LINE_HEIGHT} TL
${renderedLines}
ET`;
}

function createPdfBuffer(markdown) {
  const pages = chunkLines(getPdfLines(markdown));
  const pageObjectNumbers = pages.map((_page, index) => 4 + index * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageObjectNumbers
      .map((objectNumber) => `${objectNumber} 0 R`)
      .join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];

  pages.forEach((lines, index) => {
    const pageObjectNumber = pageObjectNumbers[index];
    const contentObjectNumber = pageObjectNumber + 1;
    const content = createPdfContent(lines);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectNumber} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`,
    );
  });

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets[index + 1] = Buffer.byteLength(pdf, 'ascii');
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'ascii');
}

function getExportFilename(run, extension) {
  const safeId = String(run?.id || 'deep-research').replace(/[^a-zA-Z0-9_-]/g, '-');
  return `deep-research-${safeId}.${extension}`;
}

/**
 * `beforeRelease` receives the exact report text every format is rendered from and must reject
 * to withhold the file; nothing is rendered until it resolves.
 */
async function buildResearchExport({ run, format, beforeRelease }) {
  const details = normalizeFormat(format);
  const markdown = getRunMarkdown(run);
  await beforeRelease?.(markdown);
  if (details.extension === 'docx') {
    return {
      ...details,
      filename: getExportFilename(run, details.extension),
      buffer: await createDocxBuffer(markdown),
    };
  }
  if (details.extension === 'pdf') {
    return {
      ...details,
      filename: getExportFilename(run, details.extension),
      buffer: createPdfBuffer(markdown),
    };
  }
  return {
    ...details,
    filename: getExportFilename(run, details.extension),
    buffer: Buffer.from(markdown, 'utf8'),
  };
}

module.exports = {
  buildResearchExport,
  createDocxBuffer,
  createPdfBuffer,
  getRunMarkdown,
  normalizeFormat,
};
