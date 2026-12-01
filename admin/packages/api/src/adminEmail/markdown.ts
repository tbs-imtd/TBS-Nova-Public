import type { Tokens } from 'marked';
import type { IOptions, Transformer } from 'sanitize-html';

type MarkdownToHtml = (markdown: string) => string;
type Sanitizer = typeof import('sanitize-html');

/**
 * Inline styles for every allowed tag, matching the dark branded layout of the Admin email
 * templates (white text on #212121). Email clients strip `<style>` blocks, so styling must be
 * inline. Every text colour keeps at least a 7:1 (WCAG AAA) contrast ratio against #212121 and the
 * #2f2f2f code surface; #767676 is only used for non-text borders.
 * A `null` style means the tag is kept without any attribute.
 */
const TAG_STYLES = {
  p: 'margin:0 0 12px;font-size:14px;line-height:1.5;color:#ffffff;',
  br: null,
  strong: null,
  b: null,
  em: null,
  i: null,
  del: null,
  s: null,
  a: 'color:#ffffff;text-decoration:underline;',
  ul: 'margin:0 0 12px;padding:0 0 0 24px;font-size:14px;line-height:1.5;color:#ffffff;',
  ol: 'margin:0 0 12px;padding:0 0 0 24px;font-size:14px;line-height:1.5;color:#ffffff;',
  li: 'margin:0 0 4px;',
  h1: 'margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:bold;color:#ffffff;',
  h2: 'margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:bold;color:#ffffff;',
  h3: 'margin:0 0 12px;font-size:18px;line-height:1.3;font-weight:bold;color:#ffffff;',
  h4: 'margin:0 0 12px;font-size:16px;line-height:1.3;font-weight:bold;color:#ffffff;',
  blockquote:
    'margin:0 0 12px;padding:0 0 0 12px;border-left:4px solid #767676;font-size:14px;line-height:1.5;color:#ffffff;',
  code: "padding:1px 4px;background-color:#2f2f2f;color:#ffffff;font-family:Consolas,'Courier New',monospace;font-size:13px;",
  pre: 'margin:0 0 12px;padding:12px;background-color:#2f2f2f;color:#ffffff;white-space:pre-wrap;word-break:break-word;',
  hr: 'margin:16px 0;border:0;border-top:1px solid #767676;height:0;',
  table: 'margin:0 0 12px;border-collapse:collapse;font-size:14px;line-height:1.5;color:#ffffff;',
  thead: null,
  tbody: null,
  tr: null,
  th: 'padding:6px 8px;border:1px solid #767676;font-weight:bold;color:#ffffff;',
  td: 'padding:6px 8px;border:1px solid #767676;color:#ffffff;',
} as const satisfies Record<string, string | null>;

type AllowedTag = keyof typeof TAG_STYLES;

const ALLOWED_TAGS = Object.keys(TAG_STYLES) as AllowedTag[];
const CELL_ALIGNMENTS = ['left', 'center', 'right'];
/** Only absolute web and mail links make sense in an email; relative and other schemes are dropped. */
const SAFE_HREF_PATTERN = /^(https?:\/\/[^/]|mailto:)/i;

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

/** Raw HTML written in the Markdown is shown as literal text instead of being interpreted. */
function renderRawHtmlAsText({ text, block }: Tokens.HTML | Tokens.Tag): string {
  const escaped = escapeHtml(text);
  return block ? `<p>${escaped.trim()}</p>\n` : escaped;
}

function withStyle(tag: AllowedTag, attribs: Record<string, string>): Record<string, string> {
  const style = TAG_STYLES[tag];
  return style == null ? attribs : { ...attribs, style };
}

/** Rebuilds each allowed tag from scratch so user-supplied attributes (style, on*, class) never survive. */
function createTagTransformer(tag: AllowedTag): Transformer {
  return (tagName, attribs) => {
    if (tag === 'a') {
      const href = attribs.href?.trim();
      const linkAttribs: Record<string, string> =
        href && SAFE_HREF_PATTERN.test(href)
          ? { href, rel: 'noopener noreferrer', target: '_blank' }
          : {};
      return { tagName, attribs: withStyle(tag, linkAttribs) };
    }
    if ((tag === 'th' || tag === 'td') && CELL_ALIGNMENTS.includes(attribs.align)) {
      return { tagName, attribs: withStyle(tag, { align: attribs.align }) };
    }
    return { tagName, attribs: withStyle(tag, {}) };
  };
}

const SANITIZE_OPTIONS: IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: Object.fromEntries(
    ALLOWED_TAGS.map((tag) => {
      const attributes: string[] = TAG_STYLES[tag] == null ? [] : ['style'];
      if (tag === 'a') {
        attributes.push('href', 'rel', 'target');
      }
      if (tag === 'th' || tag === 'td') {
        attributes.push('align');
      }
      return [tag, attributes];
    }),
  ),
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: {},
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: Object.fromEntries(ALLOWED_TAGS.map((tag) => [tag, createTagTransformer(tag)])),
  /** Links whose destination was rejected keep their text but lose the anchor. */
  exclusiveFilter: (frame) => (frame.tag === 'a' && !frame.attribs.href ? 'excludeTag' : false),
};

let rendererPromise: Promise<MarkdownToHtml> | null = null;

/**
 * `marked` is ESM-only and `sanitize-html` is heavy; both are loaded lazily so the CommonJS
 * bundle (and every `api/` test suite that loads it) does not have to resolve them eagerly.
 */
async function loadRenderer(): Promise<MarkdownToHtml> {
  const [{ Marked }, sanitizeModule] = await Promise.all([
    import('marked'),
    import('sanitize-html'),
  ]);
  const sanitizeHtml = ((sanitizeModule as { default?: Sanitizer }).default ??
    sanitizeModule) as Sanitizer;
  const markdown = new Marked({
    gfm: true,
    breaks: true,
    async: false,
    renderer: { html: renderRawHtmlAsText },
  });
  return (source) => sanitizeHtml(markdown.parse(source, { async: false }), SANITIZE_OPTIONS);
}

function getRenderer(): Promise<MarkdownToHtml> {
  rendererPromise ??= loadRenderer().catch((error: Error) => {
    rendererPromise = null;
    throw error;
  });
  return rendererPromise;
}

/**
 * Renders an administrator-authored Markdown email body to email-safe HTML.
 *
 * Security invariant: raw HTML in the source is escaped (rendered as visible text), and the
 * Markdown output is passed through a strict allowlist (no images, no user attributes, only
 * absolute http(s)/mailto links). The result is the ONLY value that may be injected unescaped
 * into an email template.
 */
export async function renderAdminEmailBodyHtml(markdown: string): Promise<string> {
  if (markdown.trim().length === 0) {
    return '';
  }
  const render = await getRenderer();
  return render(markdown);
}
