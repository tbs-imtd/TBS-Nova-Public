import { legacyCsvToPreviewHtml, parseLegacyCsv } from '../csvPreview';

describe('legacy CSV preview', () => {
  test('parses quoted commas, escaped quotes, and embedded line breaks', () => {
    expect(parseLegacyCsv('Name,Notes\r\nAda,"One, two"\r\nBob,"Said ""hello""\nagain"')).toEqual([
      ['Name', 'Notes'],
      ['Ada', 'One, two'],
      ['Bob', 'Said "hello"\nagain'],
    ]);
  });

  test('renders a table and escapes cells as text', () => {
    const html = legacyCsvToPreviewHtml('Name,Value\n<script>alert(1)</script>,42');
    expect(html).toContain('<th>Name</th>');
    expect(html).toContain('<td>&lt;script&gt;alert(1)&lt;/script&gt;</td>');
    expect(html).not.toContain('<script>alert(1)</script>');
  });
});
