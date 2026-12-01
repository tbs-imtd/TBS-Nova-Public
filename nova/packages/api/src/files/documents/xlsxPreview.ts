import { SSF } from 'xlsx';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import type {
  Alignment,
  Border,
  Borders,
  Cell,
  Color,
  Fill,
  Font,
  Style,
  Worksheet,
  WorksheetModel,
} from 'exceljs';
import { assertSafeZipSize } from './zipSafety';

const MAX_ROWS_PER_SHEET = 5_000;
const MAX_COLUMNS_PER_SHEET = 256;
const INITIAL_CELLS_PER_SHEET = 10_000;
const MAX_RICH_XLSX_HTML_BYTES = 500 * 1024;
const MAX_EXCEL_ROWS = 1_048_576;
const MAX_EXCEL_COLUMNS = 16_384;
const MAX_MERGE_RANGES_PER_SHEET = 2_000;
const MAX_MERGED_CELLS_PER_RANGE = 50_000;
const MAX_MERGED_CELLS_PER_SHEET = 100_000;
const MAX_TABLE_PRESENTATION_VISITS = 100_000;
const DEFAULT_COLUMN_WIDTH_PX = 64;
const DEFAULT_ROW_HEIGHT_PX = 20;
const SPREADSHEETML_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const SPREADSHEETML_ENTRY_PATTERN =
  /^(?:xl\/(?:workbook|styles|sharedStrings)\.xml|xl\/worksheets\/[^/]+\.xml|xl\/tables\/[^/]+\.xml|xl\/comments[^/]*\.xml)$/i;
const WORKSHEET_ENTRY_PATTERN = /^xl\/worksheets\/[^/]+\.xml$/i;
const WORKSHEET_RELATIONSHIP_ENTRY_PATTERN = /^xl\/worksheets\/_rels\/[^/]+\.xml\.rels$/i;
const PREVIEW_UNUSED_ENTRY_PATTERN = /^xl\/(?:comments(?:\/|\d)|drawings\/[^/]*\.vml$)/i;

const THEME_COLORS = [
  '#FFFFFF',
  '#000000',
  '#E7E6E6',
  '#44546A',
  '#4472C4',
  '#ED7D31',
  '#A5A5A5',
  '#FFC000',
  '#5B9BD5',
  '#70AD47',
  '#0563C1',
  '#954F72',
] as const;

const INDEXED_COLORS = [
  '#000000',
  '#FFFFFF',
  '#FF0000',
  '#00FF00',
  '#0000FF',
  '#FFFF00',
  '#FF00FF',
  '#00FFFF',
  '#000000',
  '#FFFFFF',
  '#FF0000',
  '#00FF00',
  '#0000FF',
  '#FFFF00',
  '#FF00FF',
  '#00FFFF',
  '#800000',
  '#008000',
  '#000080',
  '#808000',
  '#800080',
  '#008080',
  '#C0C0C0',
  '#808080',
  '#9999FF',
  '#993366',
  '#FFFFCC',
  '#CCFFFF',
  '#660066',
  '#FF8080',
  '#0066CC',
  '#CCCCFF',
  '#000080',
  '#FF00FF',
  '#FFFF00',
  '#00FFFF',
  '#800080',
  '#800000',
  '#008080',
  '#0000FF',
  '#00CCFF',
  '#CCFFFF',
  '#CCFFCC',
  '#FFFF99',
  '#99CCFF',
  '#FF99CC',
  '#CC99FF',
  '#FFCC99',
  '#3366FF',
  '#33CCCC',
  '#99CC00',
  '#FFCC00',
  '#FF9900',
  '#FF6600',
  '#666699',
  '#969696',
  '#003366',
  '#339966',
  '#003300',
  '#333300',
  '#993300',
  '#993366',
  '#333399',
  '#333333',
] as const;

interface PreviewColor extends Partial<Color> {
  indexed?: number;
  tint?: number;
}

interface PreviewTableStyle {
  theme?: string;
  showFirstColumn?: boolean;
  showLastColumn?: boolean;
  showRowStripes?: boolean;
  showColumnStripes?: boolean;
}

interface PreviewTableModel {
  tableRef: string;
  headerRow?: boolean;
  totalsRow?: boolean;
  style?: PreviewTableStyle;
}

interface RenderableTable extends PreviewTableModel {
  range: CellRange;
}

interface PreviewWorksheetModel extends WorksheetModel {
  tables?: PreviewTableModel[];
}

interface CellRange {
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
}

interface MergeSpan {
  rowspan: number;
  colspan: number;
}

interface RenderedWorksheet {
  name: string;
  html: string;
  css: string;
  truncatedRows: boolean;
  truncatedColumns: boolean;
  renderedRows: number;
  renderedColumns: number;
  totalRows: number;
  totalColumns: number;
}

interface TableCellPresentation {
  classes: string[];
  hasFilter: boolean;
}

const EMPTY_TABLE_PRESENTATION: TableCellPresentation = { classes: [], hasFilter: false };

class StyleRegistry {
  constructor(private readonly sheetIndex: number) {}

  private readonly classByCss = new Map<string, string>();

  private readonly rules: string[] = [];

  getClass(style: Partial<Style>): string | null {
    const { cellCss, valueCss } = styleToCss(style);
    const key = `${cellCss}|${valueCss}`;
    if (!cellCss && !valueCss) {
      return null;
    }
    const existing = this.classByCss.get(key);
    if (existing) {
      return existing;
    }
    const className = `lc-xs-${this.sheetIndex}-${this.classByCss.size}`;
    this.classByCss.set(key, className);
    if (cellCss) {
      this.rules.push(`.lc-worksheet td.${className}{${cellCss}}`);
    }
    if (valueCss) {
      this.rules.push(`.${className}>.lc-cell-value{${valueCss}}`);
    }
    return className;
  }

  toCss(): string {
    return this.rules.join('\n');
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCssString(input: string): string {
  return input.replace(
    /[\\"<>&\r\n\f]/g,
    (character) => `\\${character.charCodeAt(0).toString(16)} `,
  );
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function columnNumber(letters: string): number {
  let result = 0;
  for (const letter of letters.toUpperCase()) {
    result = result * 26 + letter.charCodeAt(0) - 64;
  }
  return result;
}

function decodeRange(reference: string): CellRange | null {
  const match = /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/i.exec(reference);
  if (!match) {
    return null;
  }
  const range = {
    startColumn: columnNumber(match[1]),
    startRow: Number(match[2]),
    endColumn: columnNumber(match[3]),
    endRow: Number(match[4]),
  };
  if (
    !Number.isSafeInteger(range.startRow) ||
    !Number.isSafeInteger(range.endRow) ||
    !Number.isSafeInteger(range.startColumn) ||
    !Number.isSafeInteger(range.endColumn) ||
    range.startRow < 1 ||
    range.startColumn < 1 ||
    range.endRow < range.startRow ||
    range.endColumn < range.startColumn ||
    range.endRow > MAX_EXCEL_ROWS ||
    range.endColumn > MAX_EXCEL_COLUMNS
  ) {
    return null;
  }
  return range;
}

function tintColor(hex: string, tint: number): string {
  if (!tint) {
    return hex;
  }
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  const transformed = channels.map((channel) => {
    const value = tint < 0 ? channel * (1 + tint) : channel + (255 - channel) * tint;
    return Math.round(clamp(value, 0, 255))
      .toString(16)
      .padStart(2, '0');
  });
  return `#${transformed.join('')}`.toUpperCase();
}

function colorToCss(color?: PreviewColor): string | null {
  if (!color) {
    return null;
  }
  const argb = color.argb?.replace(/^#/, '');
  if (argb && /^(?:[\dA-F]{6}|[\dA-F]{8})$/i.test(argb)) {
    return `#${argb.slice(-6).toUpperCase()}`;
  }
  if (typeof color.theme === 'number' && THEME_COLORS[color.theme]) {
    return tintColor(THEME_COLORS[color.theme], clamp(color.tint ?? 0, -1, 1));
  }
  if (typeof color.indexed === 'number' && INDEXED_COLORS[color.indexed]) {
    return INDEXED_COLORS[color.indexed];
  }
  return null;
}

function fontToCss(font?: Partial<Font>): string[] {
  if (!font) {
    return [];
  }
  const css: string[] = [];
  if (font.name) {
    css.push(`font-family:"${escapeCssString(font.name)}",Arial,sans-serif`);
  }
  if (typeof font.size === 'number' && Number.isFinite(font.size)) {
    css.push(`font-size:${clamp(font.size, 6, 72)}pt`);
  }
  if (font.bold) {
    css.push('font-weight:700');
  }
  if (font.italic) {
    css.push('font-style:italic');
  }
  const decorations = [
    font.underline && font.underline !== 'none' ? 'underline' : '',
    font.strike ? 'line-through' : '',
  ].filter(Boolean);
  if (decorations.length) {
    css.push(`text-decoration:${decorations.join(' ')}`);
  }
  const color = colorToCss(font.color);
  if (color) {
    css.push(`color:${color}`);
  }
  if (font.vertAlign === 'superscript') {
    css.push('vertical-align:super', 'font-size:0.75em');
  } else if (font.vertAlign === 'subscript') {
    css.push('vertical-align:sub', 'font-size:0.75em');
  }
  return css;
}

const BORDER_STYLE_MAP: Record<string, { width: number; style: string }> = {
  hair: { width: 1, style: 'dotted' },
  dotted: { width: 1, style: 'dotted' },
  dashed: { width: 1, style: 'dashed' },
  dashDot: { width: 1, style: 'dashed' },
  dashDotDot: { width: 1, style: 'dashed' },
  slantDashDot: { width: 1, style: 'dashed' },
  mediumDashed: { width: 2, style: 'dashed' },
  mediumDashDot: { width: 2, style: 'dashed' },
  mediumDashDotDot: { width: 2, style: 'dashed' },
  thin: { width: 1, style: 'solid' },
  medium: { width: 2, style: 'solid' },
  thick: { width: 3, style: 'solid' },
  double: { width: 3, style: 'double' },
};

function borderToCss(border: Partial<Border> | undefined, side: string): string | null {
  if (!border?.style) {
    return null;
  }
  const presentation = BORDER_STYLE_MAP[border.style] ?? BORDER_STYLE_MAP.thin;
  const color = colorToCss(border.color) ?? '#A6A6A6';
  return `border-${side}:${presentation.width}px ${presentation.style} ${color}`;
}

function bordersToCss(borders?: Partial<Borders>): string[] {
  if (!borders) {
    return [];
  }
  return [
    borderToCss(borders.top, 'top'),
    borderToCss(borders.right, 'right'),
    borderToCss(borders.bottom, 'bottom'),
    borderToCss(borders.left, 'left'),
  ].filter((value): value is string => value != null);
}

function fillToCss(fill?: Fill): string[] {
  if (!fill) {
    return [];
  }
  if (fill.type === 'pattern') {
    const color = colorToCss(fill.fgColor) ?? colorToCss(fill.bgColor);
    return color ? [`background-color:${color}`] : [];
  }
  const stops = fill.stops
    .map((stop) => {
      const color = colorToCss(stop.color);
      return color ? `${color} ${clamp(stop.position, 0, 1) * 100}%` : null;
    })
    .filter((value): value is string => value != null);
  if (stops.length < 2) {
    return [];
  }
  if (fill.gradient === 'angle') {
    return [`background-image:linear-gradient(${fill.degree}deg,${stops.join(',')})`];
  }
  return [`background-image:radial-gradient(circle,${stops.join(',')})`];
}

function alignmentToCss(alignment?: Partial<Alignment>): { cell: string[]; value: string[] } {
  if (!alignment) {
    return { cell: [], value: [] };
  }
  const cell: string[] = [];
  const value: string[] = [];
  const horizontal = alignment.horizontal === 'centerContinuous' ? 'center' : alignment.horizontal;
  if (horizontal && ['left', 'center', 'right', 'justify'].includes(horizontal)) {
    cell.push(`text-align:${horizontal}`);
  }
  const vertical = alignment.vertical === 'middle' ? 'middle' : alignment.vertical;
  if (vertical && ['top', 'middle', 'bottom'].includes(vertical)) {
    cell.push(`vertical-align:${vertical}`);
  }
  if (alignment.wrapText) {
    cell.push('white-space:pre-wrap', 'overflow-wrap:anywhere');
  }
  if (alignment.shrinkToFit) {
    value.push('font-size:0.8em');
  }
  if (typeof alignment.indent === 'number' && alignment.indent > 0) {
    cell.push(`padding-left:${clamp(alignment.indent, 0, 20) * 0.75 + 0.5}em`);
  }
  if (alignment.readingOrder === 'rtl') {
    cell.push('direction:rtl');
  }
  if (alignment.textRotation === 'vertical') {
    value.push('writing-mode:vertical-rl');
  } else if (typeof alignment.textRotation === 'number' && alignment.textRotation !== 0) {
    value.push(
      `transform:rotate(${clamp(alignment.textRotation, -90, 90)}deg)`,
      'display:inline-block',
    );
  }
  return { cell, value };
}

function styleToCss(style: Partial<Style>): { cellCss: string; valueCss: string } {
  const alignment = alignmentToCss(style.alignment);
  const cell = [
    ...fontToCss(style.font),
    ...fillToCss(style.fill),
    ...bordersToCss(style.border),
    ...alignment.cell,
  ];
  return { cellCss: cell.join(';'), valueCss: alignment.value.join(';') };
}

function safeHyperlink(hyperlink: string): string | null {
  const trimmed = hyperlink.trim();
  return /^(?:https?:|mailto:)/i.test(trimmed) ? trimmed : null;
}

function cellText(cell: Cell): string {
  const value = cell.formula ? cell.result : cell.value;
  if (cell.numFmt && (typeof value === 'number' || value instanceof Date)) {
    try {
      return SSF.format(cell.numFmt, value);
    } catch {
      return cell.text;
    }
  }
  if (cell.text) {
    return cell.text;
  }
  if (cell.formula) {
    return `=${cell.formula}`;
  }
  return '';
}

function renderCellValue(cell: Cell): string {
  const text = escapeHtml(cellText(cell));
  const hyperlink = safeHyperlink(cell.hyperlink ?? '');
  const content = `<span class="lc-cell-value">${text || '&nbsp;'}</span>`;
  if (!hyperlink) {
    return content;
  }
  return `<a href="${escapeHtml(hyperlink)}" target="_blank" rel="noopener noreferrer">${content}</a>`;
}

function mergeSpans(worksheet: Worksheet): Map<string, MergeSpan> {
  const spans = new Map<string, MergeSpan>();
  for (const reference of worksheet.model.merges) {
    const range = decodeRange(reference);
    if (!range) {
      continue;
    }
    spans.set(`${range.startRow}:${range.startColumn}`, {
      rowspan: range.endRow - range.startRow + 1,
      colspan: range.endColumn - range.startColumn + 1,
    });
  }
  return spans;
}

function tableAccent(theme?: string): number {
  const match = /^(?:TableStyleLight|TableStyleMedium|TableStyleDark)(\d+)$/.exec(theme ?? '');
  if (!match) {
    return 0;
  }
  return Math.max(0, (Number(match[1]) - 2) % 6);
}

function tableFamily(theme?: string): 'light' | 'medium' | 'dark' {
  if (theme?.startsWith('TableStyleLight')) {
    return 'light';
  }
  if (theme?.startsWith('TableStyleDark')) {
    return 'dark';
  }
  return 'medium';
}

function tableCellPresentation(
  table: RenderableTable,
  row: number,
  column: number,
): TableCellPresentation {
  const { range } = table;
  const classes = [
    'lc-excel-table',
    `lc-table-${tableFamily(table.style?.theme)}`,
    `lc-accent-${tableAccent(table.style?.theme)}`,
  ];
  const isHeader = table.headerRow !== false && row === range.startRow;
  const isTotal = table.totalsRow === true && row === range.endRow;
  const bodyRow = row - range.startRow - (table.headerRow === false ? 0 : 1);
  const bodyColumn = column - range.startColumn;
  if (isHeader) {
    classes.push('lc-table-header');
  } else if (isTotal) {
    classes.push('lc-table-total');
  } else {
    classes.push('lc-table-body');
    if (table.style?.showRowStripes && bodyRow % 2 === 1) {
      classes.push('lc-table-row-stripe');
    }
    if (table.style?.showColumnStripes && bodyColumn % 2 === 1) {
      classes.push('lc-table-column-stripe');
    }
  }
  if (table.style?.showFirstColumn && column === range.startColumn) {
    classes.push('lc-table-emphasis');
  }
  if (table.style?.showLastColumn && column === range.endColumn) {
    classes.push('lc-table-emphasis');
  }
  return { classes, hasFilter: isHeader };
}

function buildTablePresentations(
  tables: RenderableTable[],
  rowLimit: number,
  columnLimit: number,
): Map<string, TableCellPresentation> {
  const presentations = new Map<string, TableCellPresentation>();
  let visits = 0;
  for (const table of tables) {
    const endRow = Math.min(table.range.endRow, rowLimit);
    const endColumn = Math.min(table.range.endColumn, columnLimit);
    for (let row = table.range.startRow; row <= endRow; row += 1) {
      for (let column = table.range.startColumn; column <= endColumn; column += 1) {
        visits += 1;
        if (visits > MAX_TABLE_PRESENTATION_VISITS) {
          throw new Error('spreadsheet table presentation exceeds the preview complexity limit');
        }
        const key = `${row}:${column}`;
        if (!presentations.has(key)) {
          presentations.set(key, tableCellPresentation(table, row, column));
        }
      }
    }
  }
  return presentations;
}

function columnWidthPx(worksheet: Worksheet, column: number): number {
  const width = worksheet.getColumn(column).width;
  if (typeof width !== 'number' || !Number.isFinite(width)) {
    return DEFAULT_COLUMN_WIDTH_PX;
  }
  return Math.round(clamp(width * 7 + 5, 24, 600));
}

function rowHeightPx(worksheet: Worksheet, row: number): number {
  const height = worksheet.getRow(row).height;
  if (typeof height !== 'number' || !Number.isFinite(height)) {
    return DEFAULT_ROW_HEIGHT_PX;
  }
  return Math.round(clamp((height * 96) / 72, 12, 400));
}

function renderFreezeCss(
  sheetIndex: number,
  worksheet: Worksheet,
  rowLimit: number,
  columnLimit: number,
): string {
  const view = worksheet.views?.find((candidate) => candidate.state === 'frozen');
  if (!view || view.state !== 'frozen') {
    return '';
  }
  const frozenRows = Math.min(view.ySplit ?? 0, rowLimit);
  const frozenColumns = Math.min(view.xSplit ?? 0, columnLimit);
  const rules: string[] = [];
  let top = 0;
  for (let row = 1; row <= frozenRows; row += 1) {
    rules.push(
      `#lc-sheet-panel-${sheetIndex} .lc-row-${row}{position:sticky;top:${top}px;z-index:3}`,
    );
    top += rowHeightPx(worksheet, row);
  }
  let left = 0;
  for (let column = 1; column <= frozenColumns; column += 1) {
    rules.push(
      `#lc-sheet-panel-${sheetIndex} .lc-col-${column}{position:sticky;left:${left}px;z-index:2}`,
    );
    left += columnWidthPx(worksheet, column);
  }
  if (frozenRows && frozenColumns) {
    rules.push(`#lc-sheet-panel-${sheetIndex} .lc-frozen-intersection{z-index:4}`);
  }
  return rules.join('\n');
}

function renderWorksheet(
  worksheet: Worksheet,
  sheetIndex: number,
  cellLimit: number,
): RenderedWorksheet {
  const totalRows = worksheet.rowCount;
  const totalColumns = worksheet.columnCount;
  const rowLimit = Math.min(totalRows, MAX_ROWS_PER_SHEET, cellLimit);
  const cellBudgetColumnLimit = rowLimit
    ? Math.max(1, Math.floor(cellLimit / rowLimit))
    : MAX_COLUMNS_PER_SHEET;
  const columnLimit = Math.min(totalColumns, MAX_COLUMNS_PER_SHEET, cellBudgetColumnLimit);
  const truncatedRows = totalRows > rowLimit;
  const truncatedColumns = totalColumns > columnLimit;
  const spans = mergeSpans(worksheet);
  const styles = new StyleRegistry(sheetIndex);
  const tables: RenderableTable[] = [];
  for (const table of (worksheet.model as PreviewWorksheetModel).tables ?? []) {
    const range = typeof table.tableRef === 'string' ? decodeRange(table.tableRef) : null;
    if (range) {
      tables.push({ ...table, range });
    }
  }
  const tablePresentations = buildTablePresentations(tables, rowLimit, columnLimit);
  const frozenView = worksheet.views?.find((candidate) => candidate.state === 'frozen');
  const frozenRows = frozenView?.state === 'frozen' ? (frozenView.ySplit ?? 0) : 0;
  const frozenColumns = frozenView?.state === 'frozen' ? (frozenView.xSplit ?? 0) : 0;
  const columns: string[] = [];
  for (let column = 1; column <= columnLimit; column += 1) {
    const hidden = worksheet.getColumn(column).hidden ? ' class="lc-hidden-column"' : '';
    columns.push(`<col${hidden} style="width:${columnWidthPx(worksheet, column)}px">`);
  }
  const rows: string[] = [];
  for (let rowNumber = 1; rowNumber <= rowLimit; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const cells: string[] = [];
    for (let column = 1; column <= columnLimit; column += 1) {
      const cell = row.getCell(column);
      if (cell.isMerged && cell.master.address !== cell.address) {
        continue;
      }
      const span = spans.get(`${rowNumber}:${column}`);
      const table = tablePresentations.get(`${rowNumber}:${column}`) ?? EMPTY_TABLE_PRESENTATION;
      const styleClass = styles.getClass(cell.style);
      const classes = [...table.classes];
      if (styleClass) {
        classes.push(styleClass);
      }
      if (rowNumber <= frozenRows) {
        classes.push(`lc-row-${rowNumber}`);
      }
      if (column <= frozenColumns) {
        classes.push(`lc-col-${column}`);
      }
      if (rowNumber <= frozenRows && column <= frozenColumns) {
        classes.push('lc-frozen-intersection');
      }
      const rowspan = span ? Math.min(span.rowspan, rowLimit - rowNumber + 1) : 1;
      const colspan = span ? Math.min(span.colspan, columnLimit - column + 1) : 1;
      const spanAttributes = `${rowspan > 1 ? ` rowspan="${rowspan}"` : ''}${colspan > 1 ? ` colspan="${colspan}"` : ''}`;
      const filter = table.hasFilter
        ? '<span class="lc-filter" aria-hidden="true">&#9662;</span>'
        : '';
      const classAttribute = classes.length ? ` class="${classes.join(' ')}"` : '';
      cells.push(`<td${classAttribute}${spanAttributes}>${renderCellValue(cell)}${filter}</td>`);
    }
    const hidden = row.hidden ? ' class="lc-hidden-row"' : '';
    rows.push(
      `<tr${hidden} style="height:${rowHeightPx(worksheet, rowNumber)}px">${cells.join('')}</tr>`,
    );
  }
  const table = `<table class="lc-worksheet"><colgroup>${columns.join('')}</colgroup><tbody>${rows.join('')}</tbody></table>`;
  return {
    name: worksheet.name,
    html: table,
    css: `${styles.toCss()}\n${renderFreezeCss(sheetIndex, worksheet, rowLimit, columnLimit)}`,
    truncatedRows,
    truncatedColumns,
    renderedRows: rowLimit,
    renderedColumns: columnLimit,
    totalRows,
    totalColumns,
  };
}

function truncationBanner(sheet: RenderedWorksheet): string {
  const messages: string[] = [];
  if (sheet.truncatedRows) {
    messages.push(
      `Showing first ${sheet.renderedRows.toLocaleString()} of ${sheet.totalRows.toLocaleString()} rows.`,
    );
  }
  if (sheet.truncatedColumns) {
    messages.push(
      `Showing first ${sheet.renderedColumns.toLocaleString()} of ${sheet.totalColumns.toLocaleString()} columns.`,
    );
  }
  if (!messages.length) {
    return '';
  }
  return `<div class="lc-banner">${messages.join(' ')} Download the file to see the rest.</div>`;
}

function renderWorkbookHtml(sheets: RenderedWorksheet[], activeSheet: number): string {
  if (!sheets.length) {
    return wrapSpreadsheetDocument(
      '<p class="lc-banner">This workbook contains no visible sheets.</p>',
      '',
    );
  }
  const checkedSheet = clamp(activeSheet, 0, sheets.length - 1);
  const selectors = sheets
    .map(
      (_, index) =>
        `#lc-sheet-tab-${index}:checked~.lc-sheet-tabs label[for="lc-sheet-tab-${index}"]{background:#fff;color:#1f2937;border-color:#aeb6c2;border-bottom-color:#fff;font-weight:600}\n#lc-sheet-tab-${index}:checked~#lc-sheet-panel-${index}{display:block}`,
    )
    .join('\n');
  const radios = sheets
    .map(
      (_, index) =>
        `<input type="radio" name="lc-sheet" id="lc-sheet-tab-${index}" class="lc-sheet-tab-radio"${index === checkedSheet ? ' checked' : ''}>`,
    )
    .join('');
  const tabs =
    sheets.length > 1
      ? `<nav class="lc-sheet-tabs" aria-label="Workbook sheets">${sheets
          .map(
            (sheet, index) =>
              `<label class="lc-sheet-tab-label" for="lc-sheet-tab-${index}">${escapeHtml(sheet.name)}</label>`,
          )
          .join('')}</nav>`
      : '';
  const panels = sheets
    .map(
      (sheet, index) =>
        `<section class="lc-sheet-panel" id="lc-sheet-panel-${index}" aria-label="${escapeHtml(sheet.name)}">${truncationBanner(sheet)}<div class="lc-table-scroll">${sheet.html}</div></section>`,
    )
    .join('');
  const css = `${selectors}\n${sheets.map((sheet) => sheet.css).join('\n')}`;
  return wrapSpreadsheetDocument(`${radios}${tabs}${panels}`, css);
}

/**
 * The fixed stylesheet every spreadsheet preview starts with. It holds no workbook content, so
 * guardrail inspection may set aside this exact text (`guardrails/preview.ts`); per-workbook rules
 * such as font names follow it and stay inspected.
 */
export const SPREADSHEET_PREVIEW_STYLESHEET = `:root{color-scheme:light;--lc-grid:#d0d7de;--lc-text:#1f2328;--lc-muted:#57606a}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:#fff;color:var(--lc-text);font-family:Calibri,"Segoe UI",Arial,sans-serif;font-size:14px}
body{padding:12px}
.lc-sheet-tab-radio{position:absolute;opacity:0;pointer-events:none}
.lc-sheet-tabs{display:flex;gap:2px;overflow-x:auto;margin:0 0 10px;padding:4px 4px 0;border-bottom:1px solid #aeb6c2;background:#f3f4f6}
.lc-sheet-tab-label{cursor:pointer;white-space:nowrap;padding:5px 14px;border:1px solid transparent;border-radius:5px 5px 0 0;color:#57606a;user-select:none}
.lc-sheet-tab-label:hover{background:#fff;color:#1f2937}
.lc-sheet-panel{display:none}
.lc-table-scroll{max-width:100%;overflow:auto;border:1px solid #c7cdd4;background:#fff}
.lc-worksheet{border-spacing:0;border-collapse:separate;table-layout:fixed;background:#fff;color:#000}
.lc-worksheet td{position:relative;height:20px;padding:2px 5px;border-right:1px solid var(--lc-grid);border-bottom:1px solid var(--lc-grid);background:#fff;overflow:hidden;white-space:nowrap;vertical-align:bottom}
.lc-cell-value{display:inline-block;max-width:100%}
.lc-worksheet a{color:#0563c1;text-decoration:underline}
.lc-filter{float:right;margin-left:6px;color:currentColor;font-size:10px;line-height:1.5}
.lc-hidden-row,.lc-hidden-column{visibility:collapse}
.lc-banner{margin:0 0 8px;padding:7px 10px;border:1px solid #d0d7de;border-radius:5px;background:#f6f8fa;color:var(--lc-muted);font:12px/1.4 "Segoe UI",Arial,sans-serif}
.lc-accent-0{--lc-accent:#4472c4;--lc-accent-dark:#2f5597;--lc-accent-tint:#d9e2f3}
.lc-accent-1{--lc-accent:#ed7d31;--lc-accent-dark:#c65911;--lc-accent-tint:#fce4d6}
.lc-accent-2{--lc-accent:#a5a5a5;--lc-accent-dark:#7f7f7f;--lc-accent-tint:#e7e6e6}
.lc-accent-3{--lc-accent:#ffc000;--lc-accent-dark:#bf9000;--lc-accent-tint:#fff2cc}
.lc-accent-4{--lc-accent:#5b9bd5;--lc-accent-dark:#2e75b6;--lc-accent-tint:#ddebf7}
.lc-accent-5{--lc-accent:#70ad47;--lc-accent-dark:#548235;--lc-accent-tint:#e2f0d9}
.lc-table-medium.lc-table-header{background:var(--lc-accent);color:#fff;font-weight:700;border-color:var(--lc-accent-dark)}
.lc-table-dark.lc-table-header{background:var(--lc-accent-dark);color:#fff;font-weight:700;border-color:#404040}
.lc-table-light.lc-table-header{background:#fff;color:var(--lc-accent-dark);font-weight:700;border-bottom:2px solid var(--lc-accent)}
.lc-worksheet td.lc-table-row-stripe,.lc-worksheet td.lc-table-column-stripe{background:var(--lc-accent-tint)}
.lc-worksheet td.lc-table-total{font-weight:700;border-top:2px solid var(--lc-accent)}
.lc-worksheet td.lc-table-emphasis{font-weight:700}
`;

function wrapSpreadsheetDocument(body: string, generatedCss: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Spreadsheet preview</title>
<style>
${SPREADSHEET_PREVIEW_STYLESHEET}${generatedCss}
</style>
</head>
<body>${body}</body>
</html>`;
}

function isOpenPyxlTableRelationshipFailure(error: unknown): boolean {
  return error instanceof TypeError && error.message.includes("reading 'name'");
}

function loadXlsxArchive(buffer: Buffer): Promise<JSZip> {
  return JSZip.loadAsync(buffer);
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMarkupEnd(xml: string, start: number): number {
  let quote: '"' | "'" | null = null;
  for (let index = start; index < xml.length; index += 1) {
    const character = xml[index];
    if (quote) {
      if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '>') {
      return index;
    }
  }
  throw new Error('SpreadsheetML XML contains an unterminated tag');
}

function findSpecialMarkupEnd(xml: string, start: number): number {
  if (xml.startsWith('<!--', start)) {
    const end = xml.indexOf('-->', start + 4);
    if (end < 0) {
      throw new Error('SpreadsheetML XML contains an unterminated comment');
    }
    return end + 3;
  }
  if (xml.startsWith('<![CDATA[', start)) {
    const end = xml.indexOf(']]>', start + 9);
    if (end < 0) {
      throw new Error('SpreadsheetML XML contains an unterminated CDATA section');
    }
    return end + 3;
  }
  if (xml.startsWith('<?', start)) {
    const end = xml.indexOf('?>', start + 2);
    if (end < 0) {
      throw new Error('SpreadsheetML XML contains an unterminated processing instruction');
    }
    return end + 2;
  }
  return findMarkupEnd(xml, start + 2) + 1;
}

function findRootMarkupStart(xml: string): number | null {
  let cursor = 0;
  while (cursor < xml.length) {
    const markupStart = xml.indexOf('<', cursor);
    if (markupStart < 0) {
      return null;
    }
    if (
      xml.startsWith('<!--', markupStart) ||
      xml.startsWith('<![CDATA[', markupStart) ||
      xml.startsWith('<?', markupStart) ||
      xml.startsWith('<!', markupStart)
    ) {
      cursor = findSpecialMarkupEnd(xml, markupStart);
      continue;
    }
    return markupStart;
  }
  return null;
}

function normalizeSpreadsheetMlElementPrefixes(xml: string): string {
  const rootStart = findRootMarkupStart(xml);
  if (rootStart == null) {
    return xml;
  }
  const rootEnd = findMarkupEnd(xml, rootStart + 1);
  const rootMarkup = xml.slice(rootStart, rootEnd + 1);
  const namespacePattern = new RegExp(
    `\\bxmlns:([A-Za-z_][\\w.-]*)\\s*=\\s*(["'])${escapeRegExp(SPREADSHEETML_NAMESPACE)}\\2`,
    'g',
  );
  const prefixes = new Set<string>();
  for (const match of rootMarkup.matchAll(namespacePattern)) {
    prefixes.add(match[1]);
  }
  if (prefixes.size === 0) {
    return xml;
  }

  let result = '';
  let cursor = 0;
  while (cursor < xml.length) {
    const markupStart = xml.indexOf('<', cursor);
    if (markupStart < 0) {
      result += xml.slice(cursor);
      break;
    }
    result += xml.slice(cursor, markupStart);
    if (
      xml.startsWith('<!--', markupStart) ||
      xml.startsWith('<![CDATA[', markupStart) ||
      xml.startsWith('<?', markupStart) ||
      xml.startsWith('<!', markupStart)
    ) {
      const specialEnd = findSpecialMarkupEnd(xml, markupStart);
      result += xml.slice(markupStart, specialEnd);
      cursor = specialEnd;
      continue;
    }

    const markupEnd = findMarkupEnd(xml, markupStart + 1);
    const closing = xml[markupStart + 1] === '/';
    const nameStart = markupStart + (closing ? 2 : 1);
    let nameEnd = nameStart;
    while (nameEnd < markupEnd && !/[\s/>]/.test(xml[nameEnd])) {
      nameEnd += 1;
    }
    const qualifiedName = xml.slice(nameStart, nameEnd);
    const separator = qualifiedName.indexOf(':');
    const prefix = separator > 0 ? qualifiedName.slice(0, separator) : '';
    const localName = separator > 0 ? qualifiedName.slice(separator + 1) : qualifiedName;
    const normalizedName = prefixes.has(prefix) ? localName : qualifiedName;
    let markup = `${xml.slice(markupStart, nameStart)}${normalizedName}${xml.slice(
      nameEnd,
      markupEnd + 1,
    )}`;

    if (!closing && markupStart === rootStart) {
      const defaultNamespace = markup.match(/\bxmlns\s*=\s*(["'])(.*?)\1/);
      if (defaultNamespace && defaultNamespace[2] !== SPREADSHEETML_NAMESPACE) {
        throw new Error('SpreadsheetML root declares a conflicting default namespace');
      }
      if (!defaultNamespace) {
        const insertAt = markup.endsWith('/>') ? markup.length - 2 : markup.length - 1;
        markup = `${markup.slice(0, insertAt)} xmlns="${SPREADSHEETML_NAMESPACE}"${markup.slice(
          insertAt,
        )}`;
      }
    }

    result += markup;
    cursor = markupEnd + 1;
  }
  return result;
}

function assertSafeWorksheetMerges(xml: string, worksheetName: string): void {
  const mergePattern = /<mergeCell\b[^>]*\bref\s*=\s*(['"])([^'"]+)\1[^>]*\/?>/gi;
  let mergeCount = 0;
  let mergedCellCount = 0;
  for (const match of xml.matchAll(mergePattern)) {
    mergeCount += 1;
    if (mergeCount > MAX_MERGE_RANGES_PER_SHEET) {
      throw new Error(
        `${worksheetName}: merged-cell range count exceeds ${MAX_MERGE_RANGES_PER_SHEET}`,
      );
    }
    const range = decodeRange(match[2]);
    if (!range) {
      throw new Error(`${worksheetName}: invalid merged-cell range`);
    }
    const area = (range.endRow - range.startRow + 1) * (range.endColumn - range.startColumn + 1);
    if (area > MAX_MERGED_CELLS_PER_RANGE) {
      throw new Error(
        `${worksheetName}: merged-cell range exceeds ${MAX_MERGED_CELLS_PER_RANGE} cells`,
      );
    }
    mergedCellCount += area;
    if (mergedCellCount > MAX_MERGED_CELLS_PER_SHEET) {
      throw new Error(
        `${worksheetName}: merged cells exceed the ${MAX_MERGED_CELLS_PER_SHEET}-cell limit`,
      );
    }
  }
}

function stripUnsupportedWorksheetPreviewParts(xml: string): string {
  return xml.replace(/<(?:[A-Za-z_][\w.-]*:)?(?:legacyDrawing|legacyDrawingHF)\b[^>]*\/>/gi, '');
}

function normalizeWorksheetPreviewRelationships(xml: string): string {
  return xml
    .replace(
      /<Relationship\b(?=[^>]*\bType\s*=\s*(["'])[^"']*\/(?:comments|vmlDrawing)\1)[^>]*\/>/gi,
      '',
    )
    .replace(/Target=(["'])\/xl\/tables\//gi, 'Target=$1../tables/');
}

async function prepareXlsxPreviewBuffer(buffer: Buffer): Promise<Buffer> {
  const archive = await loadXlsxArchive(buffer);
  let changed = false;
  for (const entry of Object.values(archive.files)) {
    if (entry.dir) {
      continue;
    }
    if (PREVIEW_UNUSED_ENTRY_PATTERN.test(entry.name)) {
      archive.remove(entry.name);
      changed = true;
      continue;
    }
    if (WORKSHEET_RELATIONSHIP_ENTRY_PATTERN.test(entry.name)) {
      const xml = await entry.async('string');
      const normalized = normalizeWorksheetPreviewRelationships(xml);
      if (normalized !== xml) {
        archive.file(entry.name, normalized);
        changed = true;
      }
      continue;
    }
    if (!SPREADSHEETML_ENTRY_PATTERN.test(entry.name)) {
      continue;
    }
    const xml = await entry.async('string');
    const namespaced = normalizeSpreadsheetMlElementPrefixes(xml);
    const normalized = WORKSHEET_ENTRY_PATTERN.test(entry.name)
      ? stripUnsupportedWorksheetPreviewParts(namespaced)
      : namespaced;
    if (WORKSHEET_ENTRY_PATTERN.test(entry.name)) {
      assertSafeWorksheetMerges(normalized, entry.name);
    }
    if (normalized === xml) {
      continue;
    }
    archive.file(entry.name, normalized);
    changed = true;
  }
  return changed ? archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : buffer;
}

async function normalizeOpenPyxlTableRelationships(buffer: Buffer): Promise<Buffer> {
  const archive = await loadXlsxArchive(buffer);
  let changed = false;
  for (const entry of Object.values(archive.files)) {
    if (entry.dir || !/^xl\/worksheets\/_rels\/[^/]+\.xml\.rels$/i.test(entry.name)) {
      continue;
    }
    const xml = await entry.async('string');
    const normalized = xml.replace(/Target=(['"])\/xl\/tables\//gi, 'Target=$1../tables/');
    if (normalized === xml) {
      continue;
    }
    archive.file(entry.name, normalized);
    changed = true;
  }
  return changed ? archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : buffer;
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  const copy = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(copy).set(buffer);
  return copy;
}

async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(toArrayBuffer(buffer));
    return workbook;
  } catch (error) {
    if (!isOpenPyxlTableRelationshipFailure(error)) {
      throw error;
    }
    const normalized = await normalizeOpenPyxlTableRelationships(buffer);
    if (normalized === buffer) {
      throw error;
    }
    const retry = new ExcelJS.Workbook();
    await retry.xlsx.load(toArrayBuffer(normalized));
    return retry;
  }
}

function renderWorkbookAtCellLimit(
  workbook: ExcelJS.Workbook,
  activeWorksheetId: number,
  cellLimit: number,
): string {
  const rendered: RenderedWorksheet[] = [];
  let activeSheet = 0;
  for (let index = 0; index < workbook.worksheets.length; index += 1) {
    const worksheet = workbook.worksheets[index];
    if (worksheet.state !== 'visible') {
      continue;
    }
    if (index === activeWorksheetId) {
      activeSheet = rendered.length;
    }
    rendered.push(renderWorksheet(worksheet, rendered.length, cellLimit));
  }
  return renderWorkbookHtml(rendered, activeSheet);
}

/** Render an XLSX workbook as a safe, self-contained, read-only worksheet preview. */
export async function richExcelSheetToHtml(buffer: Buffer): Promise<string> {
  await assertSafeZipSize(buffer, { name: 'spreadsheet' });
  const previewBuffer = await prepareXlsxPreviewBuffer(buffer);
  const workbook = await loadWorkbook(previewBuffer);
  const activeWorksheetId = workbook.views?.[0]?.activeTab ?? 0;
  let cellLimit = INITIAL_CELLS_PER_SHEET;
  while (cellLimit >= 1) {
    const html = renderWorkbookAtCellLimit(workbook, activeWorksheetId, cellLimit);
    const htmlBytes = Buffer.byteLength(html, 'utf-8');
    if (htmlBytes <= MAX_RICH_XLSX_HTML_BYTES) {
      return html;
    }
    if (cellLimit === 1) {
      return wrapSpreadsheetDocument(
        '<p class="lc-banner">Preview exceeds the size limit. Download the file to view its contents.</p>',
        '',
      );
    }
    const proportionalLimit = Math.floor((cellLimit * MAX_RICH_XLSX_HTML_BYTES * 0.9) / htmlBytes);
    cellLimit = Math.max(1, Math.min(cellLimit - 1, proportionalLimit));
  }
  throw new Error('Failed to determine a spreadsheet preview cell limit');
}

export const _internal = {
  colorToCss,
  decodeRange,
  normalizeWorksheetPreviewRelationships,
  normalizeSpreadsheetMlElementPrefixes,
  prepareXlsxPreviewBuffer,
  safeHyperlink,
  stripUnsupportedWorksheetPreviewParts,
  tableAccent,
};
