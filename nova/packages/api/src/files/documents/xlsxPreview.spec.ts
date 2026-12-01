import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { bufferToOfficeHtml } from './html';
import { _internal, richExcelSheetToHtml } from './xlsxPreview';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SPREADSHEETML_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const SPREADSHEETML_ENTRY_PATTERN =
  /^(?:xl\/(?:workbook|styles|sharedStrings)\.xml|xl\/worksheets\/[^/]+\.xml|xl\/tables\/[^/]+\.xml|xl\/comments[^/]*\.xml)$/i;

async function prefixSpreadsheetMlElements(buffer: Buffer, prefix = 'artifact'): Promise<Buffer> {
  const archive = await JSZip.loadAsync(buffer);
  let changed = false;
  for (const entry of Object.values(archive.files)) {
    if (entry.dir || !SPREADSHEETML_ENTRY_PATTERN.test(entry.name)) {
      continue;
    }
    const xml = await entry.async('string');
    if (!xml.includes(`xmlns="${SPREADSHEETML_NAMESPACE}"`)) {
      continue;
    }
    const prefixed = xml
      .replace(`xmlns="${SPREADSHEETML_NAMESPACE}"`, `xmlns:${prefix}="${SPREADSHEETML_NAMESPACE}"`)
      .replace(
        /<(\/?)([A-Za-z_][\w.-]*)(?=[\s/>])/g,
        (_match, closing: string, localName: string) => `<${closing}${prefix}:${localName}`,
      );
    archive.file(entry.name, prefixed);
    changed = true;
  }
  if (!changed) {
    throw new Error('Test workbook did not contain SpreadsheetML parts to prefix');
  }
  return archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function buildStyledWorkbook(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.views = [
    {
      activeTab: 0,
      firstSheet: 0,
      visibility: 'visible',
      x: 0,
      y: 0,
      width: 12_000,
      height: 8_000,
    },
  ];
  const sheet = workbook.addWorksheet('Styled & Safe', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
  });
  sheet.columns = [
    { key: 'name', width: 24 },
    { key: 'amount', width: 16 },
    { key: 'notes', width: 30 },
    { key: 'result', width: 18 },
    { key: 'hidden', width: 12, hidden: true },
  ];
  sheet.addRows([
    ['Name', 'Amount', 'Notes', 'Result', 'Hidden'],
    ['Alpha', 1234.5, 'A wrapped note', { formula: 'B2*2', result: 2469 }, 'secret'],
    ['Beta', 9876.5, 'Second note', new Date(Date.UTC(2026, 7, 6)), 'secret'],
    ['Merged title'],
    ['Hidden row'],
  ]);
  sheet.getRow(1).height = 28;
  sheet.getRow(5).hidden = true;
  sheet.mergeCells('A4:B4');
  sheet.getCell('A1').font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 14 };
  sheet.getCell('A1').fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1F4E78' },
  };
  sheet.getCell('B2').numFmt = '#,##0.00';
  sheet.getCell('B2').border = {
    bottom: { style: 'double', color: { argb: 'FFFF0000' } },
  };
  sheet.getCell('B2').alignment = { horizontal: 'right' };
  sheet.getCell('B3').numFmt = '#,##0.00';
  sheet.getCell('C2').alignment = { wrapText: true, vertical: 'top' };
  sheet.getCell('C2').note = 'This comment is intentionally excluded from the read-only preview.';
  sheet.getCell('D2').numFmt = '#,##0';
  sheet.getCell('D3').numFmt = 'yyyy-mm-dd';
  sheet.getCell('A4').font = {
    bold: true,
    name: 'Arial";</style><script>unsafe()</script>',
  };
  sheet.addTable({
    name: 'StyledTable',
    ref: 'A1',
    headerRow: true,
    totalsRow: false,
    style: {
      theme: 'TableStyleMedium2',
      showFirstColumn: true,
      showLastColumn: false,
      showRowStripes: true,
      showColumnStripes: false,
    },
    columns: [
      { name: 'Name', filterButton: true },
      { name: 'Amount', filterButton: true },
      { name: 'Notes', filterButton: true },
      { name: 'Result', filterButton: true },
      { name: 'Hidden', filterButton: true },
    ],
    rows: [
      ['Alpha', 1234.5, 'A wrapped note', { formula: 'B2*2', result: 2469 }, 'secret'],
      ['Beta', 9876.5, 'Second note', new Date(Date.UTC(2026, 7, 6)), 'secret'],
    ],
  });

  const unsafe = workbook.addWorksheet('<script>alert(1)');
  unsafe.getCell('A1').value = '<img src=x onerror=alert(1)>';
  unsafe.getCell('A2').value = { text: 'unsafe link', hyperlink: 'javascript:alert(1)' };
  unsafe.getCell('A3').value = { text: 'safe link', hyperlink: 'https://example.com/report' };

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function moveCommentsToOpenPyxlLayout(buffer: Buffer): Promise<Buffer> {
  const archive = await JSZip.loadAsync(buffer);
  const comments = archive.file('xl/comments1.xml');
  const vmlDrawing = archive.file('xl/drawings/vmlDrawing1.vml');
  const relationships = archive.file('xl/worksheets/_rels/sheet1.xml.rels');
  if (!comments || !vmlDrawing || !relationships) {
    throw new Error('Test workbook did not contain the expected ExcelJS comment parts');
  }

  archive.file('xl/comments/comment1.xml', await comments.async('nodebuffer'));
  archive.remove(comments.name);
  archive.file('xl/drawings/commentsDrawing1.vml', await vmlDrawing.async('nodebuffer'));
  archive.remove(vmlDrawing.name);
  const relationshipXml = await relationships.async('string');
  archive.file(
    relationships.name,
    relationshipXml
      .replace(/Target=(["'])\.\.\/comments1\.xml\1/i, 'Target=$1/xl/comments/comment1.xml$1')
      .replace(
        /Target=(["'])\.\.\/drawings\/vmlDrawing1\.vml\1/i,
        'Target=$1/xl/drawings/commentsDrawing1.vml$1',
      ),
  );

  return archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function addOpenPyxlChartDrawing(buffer: Buffer): Promise<Buffer> {
  const archive = await JSZip.loadAsync(buffer);
  const worksheet = archive.file('xl/worksheets/sheet1.xml');
  const relationships = archive.file('xl/worksheets/_rels/sheet1.xml.rels');
  if (!worksheet || !relationships) {
    throw new Error('Test workbook did not contain the expected worksheet parts');
  }

  archive.file(
    worksheet.name,
    (await worksheet.async('string')).replace(
      '</worksheet>',
      '<drawing r:id="rIdChartDrawing"/></worksheet>',
    ),
  );
  archive.file(
    relationships.name,
    (await relationships.async('string')).replace(
      '</Relationships>',
      '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="/xl/drawings/drawing1.xml" Id="rIdChartDrawing"/></Relationships>',
    ),
  );
  archive.file(
    'xl/drawings/drawing1.xml',
    '<wsDr xmlns="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><oneCellAnchor><from><col>3</col><colOff>0</colOff><row>2</row><rowOff>0</rowOff></from><ext cx="5040000" cy="2520000"/><graphicFrame><nvGraphicFramePr><cNvPr id="1" name="Chart 1"/><cNvGraphicFramePr/></nvGraphicFramePr><xfrm/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></graphicFrame><clientData/></oneCellAnchor></wsDr>',
  );
  archive.file(
    'xl/drawings/_rels/drawing1.xml.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="/xl/charts/chart1.xml" Id="rId1"/></Relationships>',
  );
  archive.file(
    'xl/charts/chart1.xml',
    '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart/></c:chartSpace>',
  );

  return archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

describe('richExcelSheetToHtml', () => {
  let workbookBuffer: Buffer;

  beforeAll(async () => {
    workbookBuffer = await buildStyledWorkbook();
  });

  test('renders a styled, multi-sheet workbook on an Excel-like light canvas', async () => {
    const html = await richExcelSheetToHtml(workbookBuffer);

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('color-scheme:light');
    expect(html).toContain('Styled &amp; Safe');
    expect(html).toContain('&lt;script&gt;alert(1)');
    expect(html).toContain('lc-sheet-tab-1');
    expect(html).toContain('lc-table-medium lc-accent-0 lc-table-header');
    expect(html).toContain('lc-table-row-stripe');
    expect(html).toContain('lc-filter');
  });

  test('normalizes arbitrary SpreadsheetML element prefixes without mutating the input', async () => {
    const prefixedBuffer = await prefixSpreadsheetMlElements(workbookBuffer);
    const originalBytes = Buffer.from(prefixedBuffer);

    const html = await richExcelSheetToHtml(prefixedBuffer);

    expect(prefixedBuffer.equals(originalBytes)).toBe(true);
    expect(html).toContain('Styled &amp; Safe');
    expect(html).toContain('background-color:#1F4E78');
    expect(html).toContain('lc-table-medium lc-accent-0 lc-table-header');
    expect(html).toContain('lc-worksheet');
  });

  test('preserves attributes, foreign namespaces, comments, CDATA, and processing instructions', () => {
    const xml = `<?xml version="1.0"?>
<sheet:worksheet xmlns:sheet="${SPREADSHEETML_NAMESPACE}" xmlns:r="relationships" xmlns:a="drawing">
  <?preview keep="sheet:row"?>
  <!-- <sheet:row>comment</sheet:row> -->
  <sheet:sheetData><sheet:row r:id="rId1"><![CDATA[<sheet:row>text</sheet:row>]]><a:ext/></sheet:row></sheet:sheetData>
</sheet:worksheet>`;

    const normalized = _internal.normalizeSpreadsheetMlElementPrefixes(xml);

    expect(normalized).toContain(`<worksheet xmlns:sheet="${SPREADSHEETML_NAMESPACE}"`);
    expect(normalized).toContain(`xmlns="${SPREADSHEETML_NAMESPACE}"`);
    expect(normalized).toContain('<sheetData><row r:id="rId1">');
    expect(normalized).toContain('<a:ext/>');
    expect(normalized).toContain('<?preview keep="sheet:row"?>');
    expect(normalized).toContain('<!-- <sheet:row>comment</sheet:row> -->');
    expect(normalized).toContain('<![CDATA[<sheet:row>text</sheet:row>]]>');

    const misleadingComment = `<!-- xmlns:fake="${SPREADSHEETML_NAMESPACE}" --><worksheet xmlns="${SPREADSHEETML_NAMESPACE}"><sheetData/></worksheet>`;
    expect(_internal.normalizeSpreadsheetMlElementPrefixes(misleadingComment)).toBe(
      misleadingComment,
    );
  });

  test('keeps generated style classes distinct across worksheets', async () => {
    const workbook = new ExcelJS.Workbook();
    const first = workbook.addWorksheet('First');
    const second = workbook.addWorksheet('Second');
    first.getCell('A1').value = 'Red';
    first.getCell('A1').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFF0000' },
    };
    second.getCell('A1').value = 'Blue';
    second.getCell('A1').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0000FF' },
    };

    const html = await richExcelSheetToHtml(Buffer.from(await workbook.xlsx.writeBuffer()));

    expect(html).toMatch(/\.lc-worksheet td\.lc-xs-0-0\{[^}]*background-color:#FF0000}/);
    expect(html).toMatch(/\.lc-worksheet td\.lc-xs-1-0\{[^}]*background-color:#0000FF}/);
    expect(html).toContain('class="lc-xs-0-0"');
    expect(html).toContain('class="lc-xs-1-0"');
  });

  test('preserves direct cell formatting, dimensions, merges, values, and frozen panes', async () => {
    const html = await richExcelSheetToHtml(workbookBuffer);

    expect(html).toContain('background-color:#1F4E78');
    expect(html).toContain('color:#FFFFFF');
    expect(html).toContain('border-bottom:3px double #FF0000');
    expect(html).toContain('white-space:pre-wrap');
    expect(html).toContain('style="width:173px"');
    expect(html).toContain('style="height:37px"');
    expect(html).not.toContain('rowspan');
    expect(html).toContain('colspan="2"');
    expect(html).toContain('1,234.50');
    expect(html).toContain('2,469');
    expect(html).toContain('2026-08-06');
    expect(html).toContain('.lc-row-1{position:sticky;top:0px');
    expect(html).toContain('.lc-col-1{position:sticky;left:0px');
    expect(html).toContain('class="lc-hidden-row"');
    expect(html).toContain('class="lc-hidden-column"');
  });

  test('escapes workbook content, CSS strings, and unsafe hyperlinks', async () => {
    const html = await richExcelSheetToHtml(workbookBuffer);

    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('javascript:alert(1)');
    expect(html).toContain('href="https://example.com/report"');
    expect(html).not.toContain('</style><script>unsafe()');
    expect(html).not.toContain('<script>');
  });

  test('renders standard indexed colours beyond the first 16 entries', () => {
    expect(_internal.colorToCss({ indexed: 16 })).toBe('#800000');
    expect(_internal.colorToCss({ indexed: 40 })).toBe('#00CCFF');
    expect(_internal.colorToCss({ indexed: 63 })).toBe('#333333');
  });

  test('rejects oversized merge ranges before ExcelJS materializes them', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Unsafe merge').getCell('A1').value = 'value';
    const archive = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
    const worksheet = archive.file('xl/worksheets/sheet1.xml');
    expect(worksheet).not.toBeNull();
    const xml = await worksheet!.async('string');
    archive.file(
      worksheet!.name,
      xml.replace(
        '</sheetData>',
        '</sheetData><mergeCells count="1"><mergeCell ref = "A1:XFD1048576"/></mergeCells>',
      ),
    );
    const unsafeBuffer = await archive.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
    });

    await expect(richExcelSheetToHtml(unsafeBuffer)).rejects.toThrow(
      'merged-cell range exceeds 50000 cells',
    );
  });

  test('rejects oversized namespace-prefixed merge ranges before ExcelJS loads them', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Unsafe prefixed merge').getCell('A1').value = 'value';
    const archive = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
    const worksheet = archive.file('xl/worksheets/sheet1.xml');
    expect(worksheet).not.toBeNull();
    const xml = await worksheet!.async('string');
    archive.file(
      worksheet!.name,
      xml.replace(
        '</sheetData>',
        '</sheetData><mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>',
      ),
    );
    const unsafeBuffer = Buffer.from(
      await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
    );
    const prefixedUnsafeBuffer = await prefixSpreadsheetMlElements(unsafeBuffer, 'ss');

    await expect(richExcelSheetToHtml(prefixedUnsafeBuffer)).rejects.toThrow(
      'merged-cell range exceeds 50000 cells',
    );
  });

  test('normalizes absolute OpenPyXL table relationships before retrying ExcelJS', async () => {
    const archive = await JSZip.loadAsync(workbookBuffer);
    const relationship = archive.file('xl/worksheets/_rels/sheet1.xml.rels');
    expect(relationship).not.toBeNull();
    const xml = await relationship!.async('string');
    archive.file(
      relationship!.name,
      xml.replace(/Target=(['"])\.\.\/tables\//gi, 'Target=$1/xl/tables/'),
    );
    const openPyxlStyleBuffer = await archive.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
    });

    const html = await richExcelSheetToHtml(openPyxlStyleBuffer);
    expect(html).not.toContain('StyledTable');
    expect(html).toContain('lc-table-header');
    expect(html).toContain('Alpha');
  });

  test('ignores OpenPyXL comment and drawing parts that ExcelJS cannot reconcile', async () => {
    const openPyxlStyleBuffer = await moveCommentsToOpenPyxlLayout(workbookBuffer);

    const html = await richExcelSheetToHtml(openPyxlStyleBuffer);

    expect(html).toContain('Styled &amp; Safe');
    expect(html).toContain('A wrapped note');
    expect(html).toContain('2,469');
    expect(html).toContain('lc-worksheet');
  });

  test('removes comment drawings without stripping ordinary worksheet drawings', async () => {
    const archive = await JSZip.loadAsync(workbookBuffer);
    const worksheet = archive.file('xl/worksheets/sheet1.xml');
    const relationships = archive.file('xl/worksheets/_rels/sheet1.xml.rels');
    expect(worksheet).not.toBeNull();
    expect(relationships).not.toBeNull();

    archive.file(
      'xl/drawings/drawing1.xml',
      '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>',
    );
    archive.file(
      worksheet!.name,
      (await worksheet!.async('string')).replace(
        '</worksheet>',
        '<drawing r:id="rIdDrawing1"/></worksheet>',
      ),
    );
    archive.file(
      relationships!.name,
      (await relationships!.async('string')).replace(
        '</Relationships>',
        '<Relationship Id="rIdDrawing1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>',
      ),
    );

    const prepared = await _internal.prepareXlsxPreviewBuffer(
      await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
    );
    const preparedArchive = await JSZip.loadAsync(prepared);
    const preparedWorksheet = await preparedArchive
      .file('xl/worksheets/sheet1.xml')!
      .async('string');
    const preparedRelationships = await preparedArchive
      .file('xl/worksheets/_rels/sheet1.xml.rels')!
      .async('string');

    expect(preparedArchive.file('xl/drawings/drawing1.xml')).not.toBeNull();
    expect(preparedWorksheet).toContain('<drawing r:id="rIdDrawing1"/>');
    expect(preparedRelationships).toContain('/relationships/drawing');
    expect(preparedArchive.file('xl/comments1.xml')).toBeNull();
    expect(preparedArchive.file('xl/drawings/vmlDrawing1.vml')).toBeNull();
    expect(preparedWorksheet).not.toContain('legacyDrawing');
    expect(preparedRelationships).not.toContain('/relationships/comments');
    expect(preparedRelationships).not.toContain('/relationships/vmlDrawing');
  });

  test('is selected for both .xlsx names and extensionless XLSX MIME inputs', async () => {
    const byExtension = await bufferToOfficeHtml(
      workbookBuffer,
      'styled.xlsx',
      'application/octet-stream',
    );
    const byMime = await bufferToOfficeHtml(workbookBuffer, 'styled', XLSX_MIME);

    expect(byExtension).toContain('lc-worksheet');
    expect(byMime).toContain('lc-worksheet');
  });

  test('routes namespace-prefixed XLSX by extension and extensionless MIME', async () => {
    const prefixedBuffer = await prefixSpreadsheetMlElements(workbookBuffer, 'spreadsheet');
    const byExtension = await bufferToOfficeHtml(
      prefixedBuffer,
      'styled.xlsx',
      'application/octet-stream',
    );
    const byMime = await bufferToOfficeHtml(prefixedBuffer, 'styled', XLSX_MIME);

    expect(byExtension).toContain('Styled &amp; Safe');
    expect(byExtension).toContain('lc-worksheet');
    expect(byMime).toContain('Styled &amp; Safe');
    expect(byMime).toContain('lc-worksheet');
  });

  test('falls back to a cell preview for OpenPyXL workbooks with chart drawings', async () => {
    const chartWorkbook = await addOpenPyxlChartDrawing(workbookBuffer);

    await expect(richExcelSheetToHtml(chartWorkbook)).rejects.toThrow("reading 'anchors'");

    const html = await bufferToOfficeHtml(chartWorkbook, 'chart-workbook.xlsx', XLSX_MIME);

    expect(html).toContain('Alpha');
    expect(html).toContain('lc-sheet-panel');
    expect(html).not.toContain('lc-worksheet');
  });

  test('truncates pathological worksheet dimensions with an accurate download notice', async () => {
    const workbook = new ExcelJS.Workbook();
    const rows = workbook.addWorksheet('Rows');
    rows.getCell('A1').value = 'Visible row';
    rows.getCell('A5001').value = 'Row beyond limit';
    const columns = workbook.addWorksheet('Columns');
    columns.getCell('A1').value = 'Visible column';
    columns.getCell(1, 257).value = 'Column beyond limit';

    const html = await richExcelSheetToHtml(Buffer.from(await workbook.xlsx.writeBuffer()));

    expect(html).toContain('Showing first 5,000 of 5,001 rows.');
    expect(html).toContain('Showing first 256 of 257 columns.');
    expect(html).not.toContain('Row beyond limit');
    expect(html).not.toContain('Column beyond limit');
  });

  test('adapts moderately large worksheets to the office HTML cache limit', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Moderately large');
    worksheet.getCell('A1').value = 'Visible start';
    worksheet.getCell('J1000').value = 'Dimension marker';

    const html = await richExcelSheetToHtml(Buffer.from(await workbook.xlsx.writeBuffer()));

    expect(Buffer.byteLength(html, 'utf-8')).toBeLessThanOrEqual(512 * 1024);
    expect(html).toContain('Visible start');
    expect(html).toContain('Download the file to see the rest.');
    expect(html).not.toContain('Preview exceeds the size limit.');
  });
});
