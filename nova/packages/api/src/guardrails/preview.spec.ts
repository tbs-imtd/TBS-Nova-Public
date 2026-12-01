import ExcelJS from 'exceljs';
import {
  SPREADSHEET_PREVIEW_STYLESHEET,
  richExcelSheetToHtml,
} from '~/files/documents/xlsxPreview';
import { attachmentInspectionView, htmlInspectionText } from './preview';

async function syntheticWorkbook(cells: Array<[string, string | number]>): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sessions');
  sheet.addRow(['Session', 'Hours']);
  for (const row of cells) {
    sheet.addRow(row);
  }
  sheet.getCell('A1').font = { name: 'Synthetic Font QA', bold: true };
  sheet.getCell('A2').value = { text: 'Orion link', hyperlink: 'https://example.com/orion-qa' };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('htmlInspectionText', () => {
  it('keeps every workbook value of a real preview and drops only markup and the fixed stylesheet', async () => {
    const html = await richExcelSheetToHtml(
      await syntheticWorkbook([
        ['Alpha', 2],
        ['Jean Tremblay', 3],
        ['SECRET', 5],
      ]),
    );
    expect(html).toContain(SPREADSHEET_PREVIEW_STYLESHEET);

    const text = htmlInspectionText(html);
    const lines = text.split('\n');
    for (const value of ['Sessions', 'Session', 'Hours', 'Orion link', 'Jean Tremblay', '3', '5']) {
      expect(lines).toContain(value);
    }
    // Each cell's displayed value remains on its own line for inspection.
    expect(lines).toContain('SECRET');
    expect(lines).toContain('https://example.com/orion-qa');
    // Workbook-derived CSS, such as a font name, remains inspected.
    expect(text).toContain('Synthetic Font QA');
    expect(text).not.toContain(SPREADSHEET_PREVIEW_STYLESHEET);
    expect(text).not.toMatch(/<\/?(?:td|tr|span|table|style)\b/);
    expect(text.length).toBeLessThan(html.length);
  });

  it('keeps author-controlled names, comments, other CSS and malformed markup', () => {
    const text = htmlInspectionText(
      '<!-- note Jean Tremblay --><style>.x{font-family:Marie Dupont}</style>' +
        '<jean-tremblay data-marie-dupont="1" title="Élodie Dubois">a &lt; b &amp; c&#64;d</jean-tremblay>' +
        '<p>1 < 2 and <b>bold</b></p><!doctype other>',
    );
    const lines = text.split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'note Jean Tremblay',
        '.x{font-family:Marie Dupont}',
        'jean-tremblay',
        'data-marie-dupont',
        'Élodie Dubois',
        'a < b & c@d',
        '1 < 2 and bold',
      ]),
    );
    expect(text).toContain('doctype other');
  });

  it('reads inline markup as displayed, and each block or cell as its own line', () => {
    const lines = htmlInspectionText(
      '<p>SE<b>CR</b>ET</p><p>Jean <span class="n">Tremblay</span></p>' +
        '<table><tr><td>SECRET</td><td>Alpha</td></tr></table><div>TOP <!-- x -->SE<i>CRET</i></div>',
    ).split('\n');
    expect(lines).toEqual(
      expect.arrayContaining(['SECRET', 'Jean Tremblay', 'Alpha', 'TOP SECRET', 'x']),
    );
    expect(lines.filter((line) => line === 'SECRET')).toHaveLength(2);
  });

  it('keeps the attributes of style and script elements and their content', () => {
    const lines = htmlInspectionText(
      '<style title="Jean Tremblay" data-owner="Marie Dupont" media="print">.a{content:"</td>"}</style>' +
        '<script data-x="Élodie Dubois">var n = "<p>Luc Roy</p>";</script><p>Body</p>',
    ).split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'Jean Tremblay',
        'data-owner',
        'Marie Dupont',
        'media',
        'print',
        '.a{content:"</td>"}',
        'data-x',
        'Élodie Dubois',
        'var n = "<p>Luc Roy</p>";',
        'Body',
      ]),
    );
  });

  it('decodes every HTML named and numeric reference, so none conceals the displayed text', () => {
    const lines = htmlInspectionText(
      '<p>Fran&ccedil;ois Tremblay</p><p>&#83;&#x45;CRET</p><p>&Sopf;&eacute; Fran&ccedilois</p>' +
        '<p title="H&eacute;l&egrave;ne Roy">x &bogus; &#0;</p>',
    ).split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'François Tremblay',
        'SECRET',
        '\u{1d54a}é François',
        'Hélène Roy',
        'x &bogus; �',
      ]),
    );
  });

  it('loses no character of plain text marked as HTML', () => {
    const text = htmlInspectionText('Jean <Tremblay> SIN 046 454 286, a<b c="1');
    for (const value of ['Jean', 'Tremblay', '046 454 286', 'a<b c="1']) {
      expect(text).toContain(value);
    }
  });

  it('reads pathological markup in linear time', () => {
    const pieces = ['<a ', '<a b="', '<a b=x ', '&', '&#', '&amp', '<!--', '<style>', '< ', '<x>'];
    for (const piece of pieces) {
      const input = piece.repeat(Math.ceil(200_000 / piece.length));
      const started = performance.now();
      htmlInspectionText(input);
      expect(performance.now() - started).toBeLessThan(1_000);
    }
  });

  it('removes only an exact copy of the fixed stylesheet', () => {
    const altered = SPREADSHEET_PREVIEW_STYLESHEET.replace('Segoe UI', 'Jean Tremblay');
    expect(htmlInspectionText(`<style>${altered}</style>`)).toContain('Jean Tremblay');
  });
});

describe('attachmentInspectionView', () => {
  it('changes only the text of an HTML preview and never the original event', () => {
    const attachment = { filename: 'a.xlsx', textFormat: 'html', text: '<td>Alpha</td>' };
    expect(attachmentInspectionView(attachment)).toEqual({ ...attachment, text: 'Alpha' });
    expect(attachment.text).toBe('<td>Alpha</td>');

    const plain = { textFormat: 'text', text: '<td>Alpha</td>' };
    expect(attachmentInspectionView(plain)).toBe(plain);
    const list = [{ textFormat: 'html', text: '<td>Alpha</td>' }];
    expect(attachmentInspectionView(list)).toBe(list);
    expect(attachmentInspectionView('<td>Alpha</td>')).toBe('<td>Alpha</td>');
  });
});
