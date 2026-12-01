const MAX_PREVIEW_ROWS = 5_000;
const MAX_PREVIEW_COLUMNS = 200;
const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);

export function parseLegacyCsv(source: string): string[][] {
  const content = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  const pushField = () => {
    if (row.length < MAX_PREVIEW_COLUMNS) {
      row.push(field);
    }
    field = '';
  };

  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let index = 0; index < content.length && rows.length < MAX_PREVIEW_ROWS; index++) {
    const character = content[index];
    if (character === '"') {
      if (quoted && content[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (character === ',' && !quoted) {
      pushField();
      continue;
    }
    if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && content[index + 1] === '\n') {
        index++;
      }
      pushRow();
      continue;
    }
    field += character;
  }

  const endsWithLineBreak = /(?:\r\n|\r|\n)$/.test(content);
  if (
    rows.length < MAX_PREVIEW_ROWS &&
    (field.length > 0 || row.length > 0 || !endsWithLineBreak)
  ) {
    pushRow();
  }
  return rows;
}

export function legacyCsvToPreviewHtml(source: string): string {
  const rows = parseLegacyCsv(source);
  const tableRows = rows
    .map((row, rowIndex) => {
      const cellName = rowIndex === 0 ? 'th' : 'td';
      const cells = row.map((cell) => `<${cellName}>${escapeHtml(cell)}</${cellName}>`).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CSV</title>
<style>
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1f2937; --border: #d1d5db; --header: #f3f4f6; --alternate: #f9fafb; }
@media (prefers-color-scheme: dark) { :root { --bg: #111827; --fg: #f3f4f6; --border: #374151; --header: #1f2937; --alternate: #18212f; } }
html, body { margin: 0; background: var(--bg); color: var(--fg); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.table-wrap { max-width: 100%; overflow: auto; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { border: 1px solid var(--border); padding: 6px 9px; text-align: left; vertical-align: top; white-space: pre-wrap; }
th { position: sticky; top: 0; background: var(--header); font-weight: 600; }
tbody tr:nth-child(even) td { background: var(--alternate); }
</style>
</head>
<body><div class="table-wrap"><table><tbody>${tableRows}</tbody></table></div></body>
</html>`;
}
