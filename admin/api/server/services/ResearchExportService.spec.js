const JSZip = require('jszip');
const {
  buildResearchExport,
  createDocxBuffer,
  createPdfBuffer,
  getRunMarkdown,
  normalizeFormat,
} = require('./ResearchExportService');

const completedRun = {
  id: 'run-1',
  userId: 'user-1',
  status: 'completed',
  result: {
    markdown: '# Research report\n\nA cited finding [[1]](https://www.canada.ca/example).',
    sources: [
      {
        id: 'source-1',
        title: 'Canada source',
        url: 'https://www.canada.ca/example',
      },
    ],
  },
};

describe('ResearchExportService', () => {
  it('normalizes supported export format aliases', () => {
    expect(normalizeFormat('md')).toMatchObject({
      extension: 'md',
      contentType: 'text/markdown; charset=utf-8',
    });
    expect(normalizeFormat('word')).toMatchObject({
      extension: 'docx',
    });
  });

  it('rejects unsupported export formats', () => {
    expect(() => normalizeFormat('html')).toThrow('Unsupported Deep Research export format.');
  });

  it('uses persisted Markdown from a completed run result without relinking citations', () => {
    expect(getRunMarkdown(completedRun)).toBe(
      '# Research report\n\nA cited finding [[1]](https://www.canada.ca/example).',
    );
  });

  it('rejects export before the report is completed', () => {
    expect(() =>
      getRunMarkdown({
        id: 'run-1',
        userId: 'user-1',
        status: 'failed',
        error: 'Azure deployment missing',
      }),
    ).toThrow('Deep Research report is not ready for export.');
  });

  it('creates a DOCX export containing report text', async () => {
    const buffer = await createDocxBuffer('# Research report\n\nA cited finding.');
    const zip = await JSZip.loadAsync(buffer);
    const documentXml = await zip.file('word/document.xml').async('string');

    expect(documentXml).toContain('Research report');
    expect(documentXml).toContain('A cited finding.');
  });

  it('creates a PDF export buffer', () => {
    const buffer = createPdfBuffer('# Research report\n\nA cited finding.');

    expect(buffer.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(buffer.toString('ascii')).toContain('Research report');
  });

  it('builds export responses with filenames and content types', async () => {
    const markdown = await buildResearchExport({ run: completedRun, format: 'markdown' });
    const docx = await buildResearchExport({ run: completedRun, format: 'docx' });
    const pdf = await buildResearchExport({ run: completedRun, format: 'pdf' });

    expect(markdown.filename).toBe('deep-research-run-1.md');
    expect(markdown.buffer.toString('utf8')).toContain('Research report');
    expect(docx.filename).toBe('deep-research-run-1.docx');
    expect(docx.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(pdf.filename).toBe('deep-research-run-1.pdf');
    expect(pdf.contentType).toBe('application/pdf');
  });
});
