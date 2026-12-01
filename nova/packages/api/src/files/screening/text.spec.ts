import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { execFileSync } from 'node:child_process';
import type { ScreenedPdfDocument, ScreenedPdfPage, PdfOperatorCodes } from './text';
import {
  PDF_MAX_PAGES,
  pdfDocumentText,
  pdfOperatorCodes,
  plainTextContent,
  officePackageText,
  officePackageContent,
  UnscreenableFileError,
  assertNoEncodedPayload,
} from './text';
import { png, JPEG, pngChunk, jpegWith, jpegSegment } from './pictureFixtures.helper';
import { PictureCollector, PICTURE_MAX_COUNT } from './pictures';

const LIMIT = 480_000;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

async function zip(parts: Record<string, string | Buffer>): Promise<Buffer> {
  const archive = new JSZip();
  for (const [name, content] of Object.entries(parts)) {
    archive.file(name, content);
  }
  return archive.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    // Fixture compression level is irrelevant to the uncompressed size/entry limits.
    compressionOptions: { level: 1 },
  });
}

const paragraph = (...runs: string[]) =>
  `<w:p>${runs.map((run) => `<w:r><w:t xml:space="preserve">${run}</w:t></w:r>`).join('')}</w:p>`;

/** A synthetic DOCX with text in every part RAGFlow's DOCX parser skips. */
function syntheticDocx(extra: Record<string, string | Buffer> = {}) {
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
    'word/document.xml': `<w:document ${W}><w:body>${paragraph('Synthetic ', 'body')}${paragraph('SE', 'CRET')}<w:p><w:r><w:pict><w:txbxContent>${paragraph('Box text')}</w:txbxContent></w:pict></w:r></w:p></w:body></w:document>`,
    'word/header1.xml': `<w:hdr ${W}>${paragraph('PROTECTED C')}</w:hdr>`,
    'word/footer1.xml': `<w:ftr ${W}>${paragraph('Prepared by Jean Tremblay')}</w:ftr>`,
    'word/comments.xml': `<w:comments ${W}><w:comment w:id="0" w:author="Marie Dupont" w:initials="MD">${paragraph('See SIN 046 454 286')}</w:comment></w:comments>`,
    'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:id="1">${paragraph('Footnote: Luc Roy')}</w:footnote></w:footnotes>`,
    'word/fontTable.xml': `<w:fonts ${W}><w:font w:name="Cordia New"/></w:fonts>`,
    'word/theme/theme1.xml': `<a:theme ${A} name="Office Theme"><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Angsana New" panose="02020603050405020304"/></a:majorFont></a:fontScheme></a:theme>`,
    'word/styles.xml': `<w:styles ${W}><w:style w:styleId="Heading1"><w:rPr><w:rFonts w:ascii="Iskoola Pota"/><w:sz w:val="32"/></w:rPr></w:style></w:styles>`,
    'word/_rels/document.xml.rels':
      '<Relationships><Relationship Id="rId9" Type="hyperlink" Target="https://example.com/orion?owner=Élodie" TargetMode="External"/></Relationships>',
    'docProps/core.xml':
      '<cp:coreProperties xmlns:cp="c" xmlns:dc="d"><dc:title>Orion brief</dc:title></cp:coreProperties>',
    ...extra,
  });
}

const lines = (text: string) => text.split('\n');

async function refusal(promise: Promise<unknown>): Promise<UnscreenableFileError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(UnscreenableFileError);
    return error as UnscreenableFileError;
  }
  throw new Error('expected a refusal');
}

describe('officePackageText', () => {
  it('reads every part of a DOCX, joining runs as displayed', async () => {
    const text = await officePackageText(await syntheticDocx(), LIMIT);
    expect(lines(text)).toEqual(
      expect.arrayContaining([
        'Synthetic body',
        'SECRET',
        'Box text',
        'PROTECTED C',
        'Prepared by Jean Tremblay',
        'Marie Dupont',
        'See SIN 046 454 286',
        'Footnote: Luc Roy',
        'https://example.com/orion?owner=Élodie',
        'Orion brief',
      ]),
    );
  });

  it('does not read font faces, styling or identifiers as text', async () => {
    const text = await officePackageText(await syntheticDocx(), LIMIT);
    for (const value of ['Cordia New', 'Angsana New', 'Iskoola Pota', '02020603050405020304']) {
      expect(text).not.toContain(value);
    }
    expect(lines(text)).not.toContain('32');
  });

  it('reads PowerPoint speaker notes and comments besides the slides', async () => {
    const text = await officePackageText(
      await zip({
        'ppt/slides/slide1.xml': `<p:sld ${P} ${A}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1" descr="Photo of Luc Roy"/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Orion</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
        'ppt/notesSlides/notesSlide1.xml': `<p:notes ${P} ${A}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>SE</a:t></a:r><a:r><a:t>CRET</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`,
        'ppt/comments/comment1.xml': `<p:cmLst ${P}><p:cm authorId="0"><p:text>Ask Jean Tremblay</p:text></p:cm></p:cmLst>`,
        'ppt/commentAuthors.xml': `<p:cmAuthorLst ${P}><p:cmAuthor id="0" name="Marie Dupont" initials="MD"/></p:cmAuthorLst>`,
      }),
      LIMIT,
    );
    expect(lines(text)).toEqual(
      expect.arrayContaining([
        'Orion',
        'Photo of Luc Roy',
        'SECRET',
        'Ask Jean Tremblay',
        'Marie Dupont',
      ]),
    );
  });

  it("reads table names and custom table styles, but not Excel's built-in table styles", async () => {
    const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const table = (styleName: string) =>
      `<table ${S} id="1" name="Payroll_Jean_Tremblay" displayName="Payroll_Jean_Tremblay" ref="A1:B2"><tableStyleInfo name="${styleName}" showRowStripes="1"/></table>`;
    const text = await officePackageText(
      await zip({
        '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
        'xl/tables/table1.xml': table('TableStyleMedium2'),
        'xl/tables/table2.xml': table('TableStyleMedium29'),
        'xl/tables/table3.xml': table('Marie Dupont'),
        'xl/pivotTables/pivotTable1.xml': `<pivotTableDefinition ${S} name="Pivot"><pivotTableStyleInfo name="PivotStyleLight16"/></pivotTableDefinition>`,
      }),
      LIMIT,
    );
    expect(lines(text)).toEqual(
      expect.arrayContaining(['Payroll_Jean_Tremblay', 'TableStyleMedium29', 'Marie Dupont']),
    );
    expect(lines(text)).not.toContain('TableStyleMedium2');
    expect(lines(text)).not.toContain('PivotStyleLight16');
  });

  it('reads workbook comments, formulas, hyperlinks, names and number formats', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Payroll Jean Tremblay');
    sheet.getCell('A1').value = 'Session';
    sheet.getCell('A1').note = 'SECRET';
    sheet.getCell('B1').value = { formula: 'CONCAT("Marie ","Dupont")', result: 'Marie Dupont' };
    sheet.getCell('C1').value = {
      text: 'Orion',
      hyperlink: 'https://example.com/luc-roy',
      tooltip: 'Élodie Dubois',
    };
    sheet.getCell('D1').value = 46454286;
    sheet.getCell('D1').numFmt = '"SIN "000 000 000';
    workbook.definedNames.add("'Payroll Jean Tremblay'!$A$1", 'Owner_Hélène_Roy');
    const text = await officePackageText(Buffer.from(await workbook.xlsx.writeBuffer()), LIMIT);

    expect(text).toContain('Payroll Jean Tremblay');
    expect(lines(text)).toContain('SECRET');
    expect(text).toContain('CONCAT("Marie ","Dupont")');
    expect(text).toContain('https://example.com/luc-roy');
    expect(text).toContain('Élodie Dubois');
    expect(text).toContain('"SIN "000 000 000');
    expect(text).toContain('Owner_Hélène_Roy');
  });

  it.each([
    ['a picture', 'word/media/image1.png', 'image'],
    ['an embedded object', 'word/embeddings/oleObject1.bin', 'embedded_part'],
    ['an embedded package', 'word/embeddings/Microsoft_Excel_Worksheet.xlsx', 'embedded_part'],
    ['macros', 'word/vbaProject.bin', 'embedded_part'],
    ['an ActiveX control', 'word/activeX/activeX1.bin', 'embedded_part'],
    ['media', 'ppt/media/media1.mp4', 'embedded_part'],
    ['an unknown part', 'word/hidden.dat', 'embedded_part'],
  ])('refuses a package with %s', async (_label, part, detail) => {
    const error = await refusal(
      officePackageText(await syntheticDocx({ [part]: Buffer.from([1, 2, 3]) }), LIMIT),
    );
    expect(error.reason).toBe('content');
    expect(error.detail).toBe(detail);
  });

  it('accepts rendering resources that hold no content', async () => {
    const text = await officePackageText(
      await syntheticDocx({
        'docProps/thumbnail.jpeg': Buffer.from([0xff, 0xd8]),
        'word/fonts/font1.odttf': Buffer.from([0]),
        'word/printerSettings/printerSettings1.bin': Buffer.from([0]),
      }),
      LIMIT,
    );
    expect(text).toContain('SECRET');
  });

  it("reads custom style names, but not Word's built-in style names", async () => {
    const style = (name: string, custom = false) =>
      `<w:style w:type="paragraph"${custom ? ' w:customStyle="1"' : ''} w:styleId="s"><w:name w:val="${name}"/></w:style>`;
    const text = await officePackageText(
      await syntheticDocx({
        'word/styles.xml': `<w:styles ${W}><w:latentStyles><w:lsdException w:name="Intense Reference"/><w:lsdException w:name="Jean Tremblay"/></w:latentStyles>${style('heading 1')}${style('Header Char', true)}${style('Intense Quote Char', true)}${style('Macro Text Char', true)}${style('Macro Text')}${style('Macro Text Jean Char', true)}${style('SECRET', true)}${style('Marie Dupont Char', true)}${style('Normal,Hélène Roy')}</w:styles>`,
        'word/glossary/document.xml': `<w:glossaryDocument ${W}><w:docParts><w:docPart><w:docPartPr><w:name w:val="Header Char"/></w:docPartPr></w:docPart></w:docParts></w:glossaryDocument>`,
      }),
      LIMIT,
    );
    expect(lines(text)).toEqual(
      expect.arrayContaining([
        'Jean Tremblay',
        'SECRET',
        'Marie Dupont Char',
        'Normal,Hélène Roy',
        'Header Char',
        // A shown name is accepted only in Word's linked `<name> Char` form, exactly.
        'Macro Text',
        'Macro Text Jean Char',
      ]),
    );
    for (const builtIn of [
      'Intense Reference',
      'heading 1',
      'Intense Quote Char',
      'Macro Text Char',
    ]) {
      expect(lines(text)).not.toContain(builtIn);
    }
  });

  describe('reads each XML part in the encoding it declares', () => {
    const declared = (encoding: string, body: string) =>
      `<?xml version="1.0" encoding="${encoding}"?><w:document ${W}><w:body>${body}</w:body></w:document>`;
    const utf16be = (text: string) => Buffer.from(text, 'utf16le').swap16();

    it.each([
      [
        'UTF-16LE with a byte order mark',
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from(declared('UTF-16', paragraph('SE', 'CRET')), 'utf16le'),
        ]),
        'SECRET',
      ],
      [
        'UTF-16BE with a byte order mark',
        Buffer.concat([
          Buffer.from([0xfe, 0xff]),
          utf16be(declared('UTF-16', paragraph('Jean Tremblay'))),
        ]),
        'Jean Tremblay',
      ],
      [
        'UTF-16LE detected from its declaration',
        Buffer.from(declared('UTF-16', paragraph('SECRET')), 'utf16le'),
        'SECRET',
      ],
      [
        'UTF-8 with a byte order mark',
        Buffer.concat([
          Buffer.from([0xef, 0xbb, 0xbf]),
          Buffer.from(declared('utf-8', paragraph('Hélène Roy'))),
        ]),
        'Hélène Roy',
      ],
      [
        'Latin-1',
        Buffer.from(declared('ISO-8859-1', paragraph('Élodie Dubois')), 'latin1'),
        'Élodie Dubois',
      ],
    ])('%s', async (_label, documentXml, expected) => {
      const text = await officePackageText(
        await syntheticDocx({ 'word/document.xml': documentXml }),
        LIMIT,
      );
      expect(lines(text)).toContain(expected);
      expect(text.includes('\u0000')).toBe(false);
    });

    it.each([
      [
        'invalid UTF-8',
        Buffer.concat([Buffer.from(`<w:document ${W}>SE`), Buffer.from([0xc3, 0x28])]),
      ],
      [
        'truncated UTF-16',
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from(declared('UTF-16', paragraph('SECRET')), 'utf16le'),
          Buffer.from([0x41]),
        ]),
      ],
      ['UTF-16 without a mark or declaration', Buffer.from(paragraph('SECRET'), 'utf16le')],
      [
        'UTF-16 declared over single-byte text',
        Buffer.from(declared('UTF-16', paragraph('SECRET'))),
      ],
      [
        'UTF-8 declared over UTF-16 bytes',
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from(declared('UTF-8', paragraph('SECRET')), 'utf16le'),
        ]),
      ],
      [
        'UTF-32',
        Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), Buffer.from('<\u0000\u0000\u0000')]),
      ],
      ['an encoding Nova does not read', Buffer.from(declared('Shift_JIS', paragraph('Orion')))],
      ['a character XML forbids', Buffer.from(`<w:document ${W}>SE\u0000CRET</w:document>`)],
    ])('refuses %s', async (_label, documentXml) => {
      const error = await refusal(
        officePackageText(await syntheticDocx({ 'word/document.xml': documentXml }), LIMIT),
      );
      expect(error).toMatchObject({ reason: 'unreadable', detail: 'encoding' });
    });
  });

  it('refuses a document type declaration, whose entities could hide text', async () => {
    const error = await refusal(
      officePackageText(
        await syntheticDocx({
          'word/document.xml': `<!DOCTYPE d [<!ENTITY s "SECRET">]><w:document ${W}>&s;</w:document>`,
        }),
        LIMIT,
      ),
    );
    expect(error.reason).toBe('unreadable');
  });

  it('refuses text above the limit rather than a prefix of it', async () => {
    const error = await refusal(officePackageText(await syntheticDocx(), 100));
    expect(error).toMatchObject({ reason: 'limit', detail: 'text_limit' });
  });

  it('refuses a decompression bomb and too many parts', async () => {
    const bomb = await zip({ 'word/document.xml': Buffer.alloc(26 * 1024 * 1024, 0x20) });
    expect((await refusal(officePackageText(bomb, LIMIT))).reason).toBe('limit');

    const parts: Record<string, string> = {};
    for (let i = 0; i <= 5_000; i++) {
      parts[`customXml/item${i}.xml`] = '<a/>';
    }
    const many = await refusal(officePackageText(await zip(parts), LIMIT));
    expect(many).toMatchObject({ reason: 'limit', detail: 'zip_entries' });
  });

  it('refuses what is not a package', async () => {
    const error = await refusal(officePackageText(Buffer.from('not a word document'), LIMIT));
    expect(error.reason).toBe('unreadable');
  });
});

describe('officePackageContent for generated Files', () => {
  /** A chart's embedded workbook, whose only text is `marker`. */
  const workbook = (marker: string, extra: Record<string, string | Buffer> = {}) =>
    zip({
      '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
      'xl/workbook.xml': '<workbook><sheets><sheet name="Sheet1"/></sheets></workbook>',
      'xl/sharedStrings.xml': `<sst><si><t>${marker}</t></si></sst>`,
      ...extra,
    });
  const read = (buffer: Buffer, pictures = new PictureCollector(['png', 'jpeg'])) =>
    officePackageContent(buffer, LIMIT, { pictures, embeddedWorkbooks: true }).then((text) => ({
      text,
      pictures: pictures.pictures,
    }));

  it('collects PNG and JPEG pictures, and reads the text they carry with the document', async () => {
    const picture = png({ chunks: [pngChunk('tEXt', Buffer.from('Title\u0000Picture marker'))] });
    const { text, pictures } = await read(
      await syntheticDocx({ 'word/media/image1.png': picture, 'word/media/image2.jpeg': JPEG }),
    );
    expect(pictures.map(({ format, data }) => [format, data])).toEqual([
      ['png', picture],
      ['jpeg', JPEG],
    ]);
    expect(lines(text)).toEqual(expect.arrayContaining(['SECRET', 'Picture marker']));
  });

  it("reads a native chart's embedded workbook as part of the presentation", async () => {
    const { text, pictures } = await read(
      await zip({
        'ppt/slides/slide1.xml': `<p:sld ${P} ${A}><a:t>Slide title</a:t></p:sld>`,
        'ppt/charts/chart1.xml': '<c:chartSpace xmlns:c="c"><c:v>Series A</c:v></c:chartSpace>',
        'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': await workbook('Embedded SECRET marker', {
          'xl/media/image1.png': png(),
        }),
      }),
    );
    expect(lines(text)).toEqual(
      expect.arrayContaining(['Slide title', 'Series A', 'Embedded SECRET marker']),
    );
    expect(pictures).toHaveLength(1);
  });

  it.each([
    ['an EMF picture', 'word/media/image1.emf', Buffer.from([1, 0, 0, 0]), 'content', 'image'],
    ['a GIF picture', 'word/media/image1.gif', Buffer.from('GIF89a'), 'content', 'image'],
    ['a WebP picture', 'word/media/image1.webp', Buffer.from('RIFF'), 'content', 'image'],
    ['a malformed PNG', 'word/media/image1.png', png().subarray(0, -12), 'unreadable', 'picture'],
    ['a JPEG named as a PNG', 'word/media/image1.png', JPEG, 'unreadable', 'picture_type'],
    [
      'a JPEG with EXIF data',
      'word/media/image1.jpeg',
      jpegWith(jpegSegment(0xe1, Buffer.from('Exif\u0000\u0000'))),
      'content',
      'picture_extra',
    ],
    [
      'an OLE object',
      'word/embeddings/oleObject1.bin',
      Buffer.from([1]),
      'content',
      'embedded_part',
    ],
    [
      'an embedded document',
      'word/embeddings/Microsoft_Word_Document.docx',
      Buffer.from([1]),
      'content',
      'embedded_part',
    ],
    [
      'a macro-enabled workbook',
      'word/embeddings/Microsoft_Excel_Macro.xlsm',
      Buffer.from([1]),
      'content',
      'embedded_part',
    ],
    [
      'a workbook outside the embeddings',
      'word/media/data.xlsx',
      Buffer.from([1]),
      'content',
      'embedded_part',
    ],
    [
      'an embedded archive',
      'word/embeddings/data.zip',
      Buffer.from([1]),
      'content',
      'embedded_part',
    ],
    [
      'an embedded workbook that is not a package',
      'word/embeddings/Microsoft_Excel_Sheet1.xlsx',
      Buffer.from('not a zip'),
      'unreadable',
      'zip',
    ],
  ])('still refuses %s', async (_label, part, bytes, reason, detail) => {
    const error = await refusal(read(await syntheticDocx({ [part]: bytes })));
    expect(error).toMatchObject({ reason, detail });
  });

  it('reads embedded workbooks one level deep only, with nothing else embedded in them', async () => {
    const nested = await workbook('Inner', {
      'ppt/embeddings/Microsoft_Excel_Sheet2.xlsx': await workbook('Innermost'),
    });
    const deep = await refusal(
      read(await zip({ 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': nested })),
    );
    expect(deep).toMatchObject({ reason: 'content', detail: 'embedded_part' });

    const ole = await refusal(
      read(
        await zip({
          'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': await workbook('Inner', {
            'xl/embeddings/oleObject1.bin': Buffer.from([1]),
          }),
        }),
      ),
    );
    expect(ole).toMatchObject({ reason: 'content', detail: 'embedded_part' });
  });

  it("bounds an embedded workbook by its parent's size, entry and text budgets", async () => {
    const bomb = await workbook('Bomb', {
      'xl/worksheets/sheet1.xml': Buffer.alloc(26 * 1024 * 1024, 0x20),
    });
    expect(
      await refusal(read(await zip({ 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': bomb }))),
    ).toMatchObject({ reason: 'limit' });

    const parts: Record<string, string> = {};
    for (let i = 0; i < 2_600; i++) {
      parts[`customXml/item${i}.xml`] = '<a/>';
    }
    const halfFull = await workbook('Entries', parts);
    const entries = await refusal(
      read(await zip({ ...parts, 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': halfFull })),
    );
    expect(entries).toMatchObject({ reason: 'limit', detail: 'zip_entries' });

    const pptx = await zip({
      'ppt/slides/slide1.xml': `<p:sld ${P} ${A}><a:t>${'a'.repeat(60)}</a:t></p:sld>`,
      'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': await workbook('b'.repeat(60)),
    });
    const pictures = new PictureCollector(['png', 'jpeg']);
    await expect(
      officePackageContent(pptx, 100, { pictures, embeddedWorkbooks: true }),
    ).rejects.toMatchObject({ reason: 'limit', detail: 'text_limit' });
  });

  it('bounds the pictures of one document', async () => {
    const parts: Record<string, Buffer> = {};
    for (let i = 0; i <= PICTURE_MAX_COUNT; i++) {
      parts[`word/media/image${i}.png`] = png({ seed: i });
    }
    expect(await refusal(read(await syntheticDocx(parts)))).toMatchObject({
      reason: 'limit',
      detail: 'picture_count',
    });
  });

  it('without options, refuses pictures and embedded workbooks as before', async () => {
    const error = await refusal(
      officePackageContent(await syntheticDocx({ 'word/media/image1.png': png() }), LIMIT),
    );
    expect(error).toMatchObject({ reason: 'content', detail: 'image' });
    const embedded = await refusal(
      officePackageContent(
        await zip({ 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': await workbook('x') }),
        LIMIT,
      ),
    );
    expect(embedded).toMatchObject({ reason: 'content', detail: 'embedded_part' });
  });
});

describe('pdfDocumentText', () => {
  const IMAGE = 85;
  const FILL = 22;
  const TEXT = 44;
  const codes: PdfOperatorCodes = {
    images: new Set([IMAGE]),
    paints: new Set([IMAGE, FILL, TEXT]),
  };

  type FakePage = {
    text?: string;
    ops?: number[];
    annotations?: Array<Record<string, unknown>>;
  };

  function fakePdf(
    pages: FakePage[],
    extra: Partial<Omit<ScreenedPdfDocument, 'numPages' | 'getPage'>> & { numPages?: number } = {},
  ): ScreenedPdfDocument {
    return {
      numPages: extra.numPages ?? pages.length,
      async getPage(pageNumber: number): Promise<ScreenedPdfPage> {
        const page = pages[pageNumber - 1];
        return {
          getTextContent: async () => ({
            items: (page.text ?? '').split('\n').map((str, line) => ({
              str,
              hasEOL: true,
              transform: [12, 0, 0, 12, 20, 700 - 14 * line],
              width: 6 * str.length,
              height: 12,
            })),
          }),
          getOperatorList: async () => ({ fnArray: page.ops ?? [TEXT] }),
          getAnnotations: async () => page.annotations ?? [],
        };
      },
      getMetadata: extra.getMetadata ?? (async () => ({ info: {}, metadata: null })),
      getAttachments: extra.getAttachments ?? (async () => null),
      getOutline: extra.getOutline ?? (async () => null),
    };
  }

  it('reads page text, annotations, metadata and the outline', async () => {
    const text = await pdfDocumentText(
      fakePdf(
        [
          {
            text: 'Synthetic page',
            annotations: [
              {
                annotationType: 1,
                contentsObj: { str: 'SECRET' },
                titleObj: { str: 'Jean Tremblay' },
              },
              { annotationType: 20, fieldName: 'sin', fieldValue: '046 454 286' },
              { annotationType: 2, url: 'https://example.com/marie-dupont' },
            ],
          },
          { text: '', ops: [] },
        ],
        {
          getMetadata: async () => ({
            info: { Author: 'Luc Roy', Custom: { Owner: 'Élodie Dubois' } },
            metadata: {
              getRaw: () =>
                '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="r"><rdf:Description xmlns:dc="d" xmlns:pdf="p" pdf:Producer="Marie Dupont"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Orion brief</rdf:li></rdf:Alt></dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>',
            },
          }),
          getOutline: async () => [{ title: 'Part 1', items: [{ title: 'Hélène Roy' }] }],
        },
      ),
      codes,
      LIMIT,
    );
    expect(lines(text)).toEqual(
      expect.arrayContaining([
        'SECRET',
        'Jean Tremblay',
        '046 454 286',
        'https://example.com/marie-dupont',
        'Luc Roy',
        'Élodie Dubois',
        'Orion brief',
        'Marie Dupont',
        'Hélène Roy',
      ]),
    );
    expect(text).toContain('Synthetic page');
  });

  it.each([
    ['a picture on a page with text', [{ text: 'Cover', ops: [TEXT, IMAGE] }], 'pdf_image'],
    [
      'a scanned page among text pages',
      [{ text: 'Intro' }, { text: '', ops: [IMAGE] }],
      'pdf_image',
    ],
    [
      'a page of marks without text',
      [{ text: 'Intro' }, { text: ' ', ops: [FILL] }],
      'pdf_page_without_text',
    ],
    [
      'an attached file',
      [{ text: 'Intro', annotations: [{ annotationType: 17, file: {} }] }],
      'pdf_attachment',
    ],
  ])('refuses a PDF with %s', async (_label, pages, detail) => {
    const error = await refusal(pdfDocumentText(fakePdf(pages), codes, LIMIT));
    expect(error).toMatchObject({ reason: 'content', detail });
  });

  it('refuses embedded files, too many pages and too much text', async () => {
    const attached = fakePdf([{ text: 'Intro' }], {
      getAttachments: async () => ({ 'a.docx': { content: new Uint8Array() } }),
    });
    expect((await refusal(pdfDocumentText(attached, codes, LIMIT))).detail).toBe('pdf_attachment');

    const long = fakePdf([{ text: 'Intro' }], { numPages: PDF_MAX_PAGES + 1 });
    expect((await refusal(pdfDocumentText(long, codes, LIMIT))).reason).toBe('limit');

    const wordy = fakePdf([{ text: 'x'.repeat(200) }]);
    expect(await refusal(pdfDocumentText(wordy, codes, 100))).toMatchObject({
      reason: 'limit',
      detail: 'text_limit',
    });
  });
});

/**
 * A one-page PDF drawing `content` with Helvetica as /F1 and Times as /F2 (standard fonts,
 * whose metrics pdf.js knows), in WinAnsi so `é` is one byte.
 */
function onePagePdf(content: string, xmp?: string): Buffer {
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R${xmp ? ' /Metadata 7 0 R' : ''} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 200] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  if (xmp) {
    objects.push(
      `<< /Type /Metadata /Subtype /XML /Length ${Buffer.byteLength(xmp)} >>\nstream\n${xmp}\nendstream`,
    );
  }
  let body = '%PDF-1.7\n';
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/**
 * Real pdf.js output for each PDF. pdf.js is ESM-only and Jest here runs CommonJS, so a child
 * Node process loads it and returns what `pdfDocumentText` reads: text runs with their real
 * geometry, operators and annotations. Only the joining under test runs in Jest.
 */
function realPdfJs(pdfs: Buffer[]): {
  ops: Record<string, number>;
  documents: ScreenedPdfDocument[];
} {
  const script = `
    import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const documents = [];
    for (const data of JSON.parse(input)) {
      const pdf = await getDocument({ data: new Uint8Array(Buffer.from(data, 'base64')), isEvalSupported: false, verbosity: 0 }).promise;
      const pages = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        pages.push({
          text: await page.getTextContent(),
          fnArray: (await page.getOperatorList()).fnArray,
          annotations: await page.getAnnotations(),
        });
      }
      const { info, metadata } = await pdf.getMetadata();
      documents.push({ pages, info, xmp: metadata?.getRaw() ?? null });
      await pdf.destroy();
    }
    process.stdout.write(JSON.stringify({ ops: OPS, documents }));
  `;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: __dirname,
    input: JSON.stringify(pdfs.map((pdf) => pdf.toString('base64'))),
    maxBuffer: 16 * 1024 * 1024,
  });
  type Dump = {
    pages: Array<{
      text: Awaited<ReturnType<ScreenedPdfPage['getTextContent']>>;
      fnArray: number[];
      annotations: Array<Record<string, unknown>>;
    }>;
    info: unknown;
    xmp: string | null;
  };
  const { ops, documents } = JSON.parse(output.toString('utf8')) as {
    ops: Record<string, number>;
    documents: Dump[];
  };
  return {
    ops,
    documents: documents.map(({ pages, info, xmp }) => ({
      numPages: pages.length,
      getPage: async (pageNumber: number) => ({
        getTextContent: async () => pages[pageNumber - 1].text,
        getOperatorList: async () => ({ fnArray: pages[pageNumber - 1].fnArray }),
        getAnnotations: async () => pages[pageNumber - 1].annotations,
      }),
      getMetadata: async () => ({ info, metadata: xmp == null ? null : { getRaw: () => xmp } }),
      getAttachments: async () => null,
      getOutline: async () => null,
    })),
  };
}

describe('pdfDocumentText with real pdf.js geometry', () => {
  const CASES: Array<[label: string, content: string, expected: string]> = [
    [
      'a font size change inside a word',
      'BT /F1 12 Tf 20 100 Td (SE) Tj /F1 11 Tf (CRET) Tj ET',
      'SECRET',
    ],
    [
      'a font change inside a word',
      'BT /F1 12 Tf 20 100 Td (SE) Tj /F2 12 Tf (CRET) Tj ET',
      'SECRET',
    ],
    [
      'a word split across text objects that touch',
      'BT /F1 12 Tf 20 100 Td (SE) Tj ET BT /F2 12 Tf 36.008 100 Td (CRET) Tj ET',
      'SECRET',
    ],
    ['kerning inside a word', 'BT /F1 12 Tf 20 100 Td [(SE) -40 (CRET)] TJ ET', 'SECRET'],
    ['a raised run inside a word', 'BT /F1 12 Tf 20 100 Td (SE) Tj 4 Ts (CRET) Tj ET', 'SECRET'],
    [
      'a rotated word with a size change',
      'BT /F1 12 Tf 0 1 -1 0 100 20 Tm (SE) Tj /F1 11 Tf (CRET) Tj ET',
      'SECRET',
    ],
    ['a space in the text', 'BT /F1 12 Tf 20 100 Td (Hélène Roy) Tj ET', 'Hélène Roy'],
    ['words placed apart', 'BT /F1 12 Tf 20 100 Td (Hélène) Tj 50 0 Td (Roy) Tj ET', 'Hélène Roy'],
    [
      'words spaced by TJ',
      'BT /F1 12 Tf 20 100 Td [(Jean) -3000 (Tremblay)] TJ ET',
      'Jean Tremblay',
    ],
    [
      'columns of one line',
      'BT /F1 12 Tf 20 100 Td (PROTECTED) Tj ET BT /F1 12 Tf 300 100 Td (B) Tj ET',
      'PROTECTED B',
    ],
    [
      'words drawn right to left',
      'BT /F1 12 Tf 300 100 Td (Jean) Tj ET BT /F1 12 Tf 20 100 Td (Tremblay) Tj ET',
      'Jean Tremblay',
    ],
    [
      'words on separate lines',
      'BT /F1 12 Tf 20 100 Td (Jean) Tj ET BT /F1 12 Tf 20 60 Td (Tremblay) Tj ET',
      'Jean\nTremblay',
    ],
  ];
  /* Word writes XMP properties as attributes as well as elements. */
  const XMP =
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:dc="http://purl.org/dc/elements/1.1/" pdf:Producer="Jean Tremblay"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">SECRET</rdf:li></rdf:Alt></dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
  let ops: Record<string, number>;
  let documents: ScreenedPdfDocument[];

  beforeAll(() => {
    ({ ops, documents } = realPdfJs([
      ...CASES.map(([, content]) => onePagePdf(content)),
      onePagePdf('BT /F1 12 Tf 20 100 Td (Orion) Tj ET', XMP),
    ]));
  }, 60_000);

  it('reads the whole XMP packet, attributes included', async () => {
    const text = await pdfDocumentText(documents[CASES.length], pdfOperatorCodes(ops), LIMIT);
    expect(lines(text)).toEqual(expect.arrayContaining(['Orion', 'SECRET', 'Jean Tremblay']));
  });

  it.each(CASES.map((testCase, index) => [...testCase, index] as const))(
    'reads %s as displayed',
    async (_label, _content, expected, index) => {
      const text = await pdfDocumentText(documents[index], pdfOperatorCodes(ops), LIMIT);
      expect(text.startsWith(`${expected}\n`)).toBe(true);
    },
  );

  it('refuses text runs without the geometry to join them', async () => {
    const pdf: ScreenedPdfDocument = {
      ...documents[0],
      getPage: async () => ({
        getTextContent: async () => ({ items: [{ str: 'SE' }, { str: 'CRET' }] }),
        getOperatorList: async () => ({ fnArray: [] }),
        getAnnotations: async () => [],
      }),
    };
    expect(await refusal(pdfDocumentText(pdf, pdfOperatorCodes(ops), LIMIT))).toMatchObject({
      reason: 'unreadable',
      detail: 'pdf_text_geometry',
    });
  });
});

describe('plainTextContent', () => {
  const utf16le = (text: string) =>
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

  it.each([
    ['UTF-8', Buffer.from('Hélène Roy\nSECRET'), 'Hélène Roy\nSECRET'],
    ['UTF-8 with a byte order mark', Buffer.from('\ufeffSECRET'), 'SECRET'],
    ['UTF-16LE with a byte order mark', utf16le('Hélène Roy\r\nSECRET'), 'Hélène Roy\r\nSECRET'],
    [
      'UTF-16BE with a byte order mark',
      Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('SECRET', 'utf16le').swap16()]),
      'SECRET',
    ],
    [
      'Windows-1252',
      /* `É`, then curly quotes at 0x93 and 0x94, as a spreadsheet exports them. */
      Buffer.from([0xc9, 0x6c, 0x6f, 0x64, 0x69, 0x65, 0x3b, 0x93, 0x4f, 0x94, 0x09, 0x42]),
      'Élodie;“O”\tB',
    ],
  ])('reads %s', (_label, bytes, expected) => {
    expect(plainTextContent(bytes)).toBe(expected);
  });

  it.each([
    ['UTF-16 without a byte order mark', Buffer.from('SECRET', 'utf16le'), 'encoding'],
    ['truncated UTF-16', Buffer.concat([utf16le('SECRET'), Buffer.from([0x41])]), 'encoding'],
    ['UTF-32', Buffer.from([0xff, 0xfe, 0, 0, 0x53, 0, 0, 0]), 'encoding'],
    ['binary content', Buffer.from([0x53, 0x45, 0x01, 0x43, 0x52, 0x45, 0x54]), 'encoding'],
    [
      'an Office package',
      Buffer.from('PK\u0003\u0004\u0014\u0000word/document.xml'),
      'type_mismatch',
    ],
    ['a PDF', Buffer.from('%PDF-1.7\n(SECRET) Tj'), 'type_mismatch'],
    [
      'a legacy Office document',
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      'type_mismatch',
    ],
    ['rich text', Buffer.from('{\\rtf1\\ansi SE\\b CRET}'), 'type_mismatch'],
  ])('refuses %s', (_label, bytes, detail) => {
    expect(() => plainTextContent(bytes)).toThrow(
      expect.objectContaining({ reason: 'unreadable', detail }),
    );
  });
});

describe('assertNoEncodedPayload', () => {
  it('refuses a data URI payload and accepts ordinary text', () => {
    expect(() => assertNoEncodedPayload('<img src="data:image/png;base64,iVBORw0KGgo=">')).toThrow(
      UnscreenableFileError,
    );
    expect(() =>
      assertNoEncodedPayload('![x](DATA:text/plain;charset=utf-8;base64,U0VDUkVU)'),
    ).toThrow(UnscreenableFileError);
    expect(() =>
      assertNoEncodedPayload('The data: field holds base64, encoded later.'),
    ).not.toThrow();
  });
});
