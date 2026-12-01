import { SPREADSHEET_PREVIEW_STYLESHEET } from '~/files/documents/xlsxPreview';
import { namedCharacterReference } from './htmlEntities';

/**
 * Standard HTML element and attribute names. Only these are markup syntax; any other tag or
 * attribute name is author-controlled and stays in the inspected text.
 */
const HTML_ELEMENTS = new Set(
  (
    'a abbr address article aside b bdi bdo blockquote body br button caption cite code col ' +
    'colgroup dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 ' +
    'h2 h3 h4 h5 h6 head header hgroup hr html i img input ins kbd label legend li link main ' +
    'mark menu meta nav ol optgroup option p pre q s samp script section select small span ' +
    'strong style sub summary sup table tbody td textarea tfoot th thead time title tr u ul var wbr'
  ).split(' '),
);
const HTML_ATTRIBUTES = new Set(
  (
    'alt aria-controls aria-describedby aria-hidden aria-label aria-labelledby charset ' +
    'checked class colspan content dir for headers height href http-equiv id lang name rel ' +
    'role rowspan scope span src start style tabindex target title type value width'
  ).split(' '),
);
/**
 * Elements a browser lays out as their own block or cell. Their boundaries end a displayed
 * line; every other element (inline formatting and unknown names alike) joins the text around
 * it, preserving words split across formatting tags.
 */
const BLOCK_ELEMENTS = new Set(
  (
    'address article aside blockquote body br caption col colgroup dd details dialog div dl dt ' +
    'fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html legend ' +
    'li main menu nav ol optgroup option p pre script section select style summary table tbody ' +
    'td textarea tfoot th thead title tr ul'
  ).split(' '),
);
/** Elements whose content is raw text up to their end tag, never markup. */
const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);

/** A numeric or named character reference; the semicolon is optional, as browsers allow. */
const CHARACTER_REFERENCE =
  /&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,7})|([A-Za-z][A-Za-z0-9]{0,31}))(;?)/g;

/**
 * Decodes character references with the HTML Standard's complete named table, so no named
 * reference (`Fran&ccedil;ois`, `&Sscr;ECRET`) conceals the text a reader sees. A name without
 * its semicolon decodes as its longest legacy prefix, as browsers do. Invalid code points read
 * as U+FFFD.
 */
function decodeEntities(text: string): string {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(
    CHARACTER_REFERENCE,
    (reference, dec?: string, hex?: string, name?: string, semicolon?: string) => {
      if (name) {
        const exact = semicolon ? namedCharacterReference(`${name};`) : undefined;
        if (exact != null) {
          return exact;
        }
        /* Legacy names are at most six characters and decode without a semicolon. */
        for (let length = Math.min(name.length, 6); length > 1; length--) {
          const legacy = namedCharacterReference(name.slice(0, length));
          if (legacy != null) {
            return legacy + name.slice(length) + (semicolon ?? '');
          }
        }
        return reference;
      }
      const code = dec ? Number(dec) : parseInt(hex as string, 16);
      if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return '�';
      }
      return String.fromCodePoint(code);
    },
  );
}

/** The index of the `>` ending a tag that starts at `from`, outside quoted values, or -1. */
function tagEnd(html: string, from: number): number {
  let quote = '';
  for (let index = from; index < html.length; index++) {
    const char = html[index];
    if (quote) {
      if (char === quote) {
        quote = '';
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return index;
    }
  }
  return -1;
}

const isSpace = (char: string) =>
  char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f';

/** Each attribute of a tag's source as its name and raw value, in one forward pass. */
function* attributesOf(source: string): Generator<[string, string]> {
  let index = 0;
  const length = source.length;
  while (index < length) {
    while (index < length && (isSpace(source[index]) || source[index] === '/')) {
      index++;
    }
    const nameStart = index;
    while (index < length && !isSpace(source[index]) && source[index] !== '/') {
      if (source[index] === '=' && index > nameStart) {
        break;
      }
      index++;
    }
    if (index === nameStart) {
      break;
    }
    const name = source.slice(nameStart, index);
    while (index < length && isSpace(source[index])) {
      index++;
    }
    if (source[index] !== '=') {
      yield [name, ''];
      continue;
    }
    index++;
    while (index < length && isSpace(source[index])) {
      index++;
    }
    const quote = source[index];
    if (quote === '"' || quote === "'") {
      const close = source.indexOf(quote, index + 1);
      const end = close === -1 ? length : close;
      yield [name, source.slice(index + 1, end)];
      index = end + 1;
      continue;
    }
    const valueStart = index;
    while (index < length && !isSpace(source[index])) {
      index++;
    }
    yield [name, source.slice(valueStart, index)];
  }
}

/**
 * The text of an HTML document as guardrail inspection reads it.
 *
 * Displayed text comes first, as a reader sees it: character references decoded with the full
 * named table, inline elements joined (`Jean <span>Tremblay` reads `Jean Tremblay`), and each
 * block or table cell ending a line. Raw markup reads to NER as prose (`body{margin:0;min`,
 * `</span></td></tr><tr` became PERSON findings), which this view avoids.
 *
 * Everything else an author or a workbook supplies follows the line it appears on, each item
 * on its own line: every attribute value (including those of `<style>` and `<script>`), unknown
 * tag and attribute names, comments, other declarations, script, and CSS bar the renderer's
 * fixed stylesheet, which holds no content. Only standard element and attribute names, markup
 * punctuation and `<!doctype html>` are dropped. The view never depends on who marked the text
 * as HTML: plain text read this way loses no character an author wrote.
 *
 * One forward scan; each character is visited a bounded number of times.
 */
export function htmlInspectionText(html: string): string {
  const lines: string[] = [];
  const pending: string[] = [];
  let display = '';
  const push = (target: string[], value: string) => {
    for (const line of value.split(/\r\n|[\r\n]/)) {
      const trimmed = line.trim();
      if (trimmed) {
        target.push(trimmed);
      }
    }
  };
  const author = (value: string) => push(pending, value);
  /* Ends the displayed line, then the authored items seen within it. */
  const boundary = () => {
    push(lines, display);
    display = '';
    for (const item of pending) {
      lines.push(item);
    }
    pending.length = 0;
  };

  const length = html.length;
  let index = 0;
  while (index < length) {
    const open = html.indexOf('<', index);
    if (open === -1) {
      display += decodeEntities(html.slice(index));
      break;
    }
    display += decodeEntities(html.slice(index, open));
    index = open;

    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      author(html.slice(open + 4, close === -1 ? length : close));
      index = close === -1 ? length : close + 3;
      continue;
    }
    const next = html[open + 1] ?? '';
    if (next === '!' || next === '?') {
      const close = html.indexOf('>', open + 2);
      const declaration = html.slice(open + 2, close === -1 ? length : close);
      if (!/^doctype\s+html\s*$/i.test(declaration)) {
        author(declaration);
      }
      index = close === -1 ? length : close + 1;
      continue;
    }
    const closing = next === '/';
    const nameStart = open + (closing ? 2 : 1);
    if (!/[A-Za-z]/.test(html[nameStart] ?? '')) {
      display += '<';
      index = open + 1;
      continue;
    }
    const close = tagEnd(html, nameStart);
    if (close === -1) {
      /* An unterminated tag: everything after it stays, as written. */
      display += decodeEntities(html.slice(open));
      break;
    }
    const source = html.slice(nameStart, close);
    index = close + 1;
    const nameLength = source.search(/[\s/]|$/);
    const tag = source.slice(0, nameLength);
    const name = tag.toLowerCase();

    if (BLOCK_ELEMENTS.has(name)) {
      boundary();
    }
    if (!HTML_ELEMENTS.has(name)) {
      author(tag);
    }
    for (const [attribute, value] of attributesOf(source.slice(nameLength))) {
      if (!HTML_ATTRIBUTES.has(attribute.toLowerCase())) {
        author(attribute);
      }
      author(decodeEntities(value));
    }
    if (closing || !RAW_TEXT_ELEMENTS.has(name) || source.endsWith('/')) {
      continue;
    }
    /* Raw text runs to the matching end tag, whatever it contains. */
    const endTag = new RegExp(`</${name}[\\s/>]`, 'ig');
    endTag.lastIndex = index;
    const found = endTag.exec(html);
    const contentEnd = found ? found.index : length;
    const content = html.slice(index, contentEnd);
    author(name === 'style' ? content.split(SPREADSHEET_PREVIEW_STYLESHEET).join('\n') : content);
    index = contentEnd;
  }
  boundary();
  return lines.join('\n');
}

/**
 * The value a deferred attachment event is inspected as. An HTML preview (`textFormat: 'html'`)
 * is inspected through `htmlInspectionText`; every other field, and every other event, is
 * inspected unchanged. The event itself is released unchanged. The marker cannot hide text:
 * the HTML view keeps every character an author supplied, so it only changes the layout.
 */
export function attachmentInspectionView(value: unknown): unknown {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  const attachment = value as Record<string, unknown>;
  if (attachment.textFormat !== 'html' || typeof attachment.text !== 'string') {
    return value;
  }
  return { ...attachment, text: htmlInspectionText(attachment.text) };
}
