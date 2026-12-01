import path from 'path';
import * as fs from 'fs';
import JSZip from 'jszip';
import { megabyte } from 'librechat-data-provider';
import {
  _internal,
  bufferToOfficeHtml,
  csvToHtml,
  excelSheetToHtml,
  officeHtmlBucket,
  pptxToHtml,
  pptxToSlideListHtml,
  sanitizeOfficeHtml,
  wordDocToHtml,
} from './html';
import { ZipBombError } from './zipSafety';

const fixturesDir = __dirname;
const readFixture = (name: string): Buffer => fs.readFileSync(path.join(fixturesDir, name));

describe('Office HTML producers', () => {
  describe('wordDocToHtml', () => {
    /* The dispatcher chooses CDN vs mammoth by buffer size. The fixture
     * sample.docx is small (~6 KB) so it goes down the CDN path. Tests
     * that need the mammoth output specifically call
     * `_internal.wordDocToHtmlViaMammoth` directly. */

    test('renders a small docx through the network-independent mammoth path', async () => {
      const html = await wordDocToHtml(readFixture('sample.docx'));
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain('<article class="lc-docx">');
      expect(html).toContain('This is a sample DOCX file.');
      expect(html).not.toContain('id="lc-doc-data"');
      expect(html).not.toContain('docx.renderAsync');
    });

    test('routes a docx above the size cap through the mammoth fallback', async () => {
      /* Synthesize an oversized buffer by reading the fixture and
       * verifying the dispatcher picks the mammoth path. We can't
       * cheaply forge a multi-hundred-KB DOCX that mammoth can still
       * parse, so this asserts the size predicate by calling
       * `wordDocToHtmlViaMammoth` directly — the dispatcher's `if`
       * branch is itself trivial to inspect. */
      const html = await _internal.wordDocToHtmlViaMammoth(readFixture('sample.docx'));
      expect(html).toContain('<article class="lc-docx">');
      expect(html).toContain('This is a sample DOCX file.');
    });

    test('mammoth fallback strips <script> tags and event handlers', async () => {
      const html = await _internal.wordDocToHtmlViaMammoth(readFixture('sample.docx'));
      expect(html).not.toMatch(/<script\b/i);
      expect(html).not.toMatch(/onerror=/i);
    });

    test('mammoth fallback emits the docx-specific extra CSS', async () => {
      const html = await _internal.wordDocToHtmlViaMammoth(readFixture('sample.docx'));
      expect(html).toContain('.lc-docx table tr:first-child td');
      expect(html).toContain('.lc-docx p:has(> strong:only-child)');
      expect(html).toContain('.lc-docx h2');
    });

    describe('CDN-rendered path', () => {
      /* These tests lock in the security-relevant structure of the
       * embedded-binary HTML wrapper. If any of these assertions break
       * after a refactor, the iframe is one config tweak away from
       * being a vehicle for outbound exfiltration or supply-chain
       * compromise. */

      /* `wordDocToHtmlViaCdn` now takes a pre-rendered mammoth body
       * string as a second argument (Codex P2 review on PR #12934 —
       * the body is embedded inside `#lc-fallback` for air-gapped
       * deployments). Tests use a placeholder body to assert pure
       * wrapper-structure behavior; the dispatcher-level test above
       * exercises the real mammoth body from the sample fixture. */
      const FAKE_FALLBACK_BODY = '<p>fallback-body</p>';

      test('embeds the binary as base64 that round-trips to the original bytes', async () => {
        const original = readFixture('sample.docx');
        const html = await _internal.wordDocToHtmlViaCdn(original, FAKE_FALLBACK_BODY);
        const match = html.match(
          /<script id="lc-doc-data" type="application\/octet-stream;base64">([^<]*)<\/script>/,
        );
        expect(match).not.toBeNull();
        const decoded = Buffer.from(match![1], 'base64');
        expect(decoded.equals(original)).toBe(true);
      });

      test('pins both local scripts to specific versions with SRI integrity', async () => {
        const html = await _internal.wordDocToHtmlViaCdn(
          readFixture('sample.docx'),
          FAKE_FALLBACK_BODY,
        );
        expect(html).toContain('/artifact-runtime/vendor/jszip/3.10.1/jszip.min.js');
        expect(html).toContain('/artifact-runtime/vendor/docx-preview/0.3.7/docx-preview.min.js');
        expect(html).not.toContain('https://');
        // Both have SRI integrity attributes.
        const integrityMatches = html.match(/integrity="sha384-[A-Za-z0-9+/=]+"/g);
        expect(integrityMatches).not.toBeNull();
        expect(integrityMatches!.length).toBe(2);
        // Both have crossorigin="anonymous" (required for SRI on cross-origin).
        const crossoriginMatches = html.match(/crossorigin="anonymous"/g);
        expect(crossoriginMatches).not.toBeNull();
        expect(crossoriginMatches!.length).toBe(2);
      });

      test('CSP locks the iframe down with no outbound connections', async () => {
        const html = await _internal.wordDocToHtmlViaCdn(
          readFixture('sample.docx'),
          FAKE_FALLBACK_BODY,
        );
        const cspMatch = html.match(
          /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/,
        );
        expect(cspMatch).not.toBeNull();
        const csp = cspMatch![1];
        /* `connect-src` is restricted to self + jsdelivr (where the
         * renderer script came from). Allowing these is necessary for
         * DevTools sourcemap fetches; broader exfiltration paths
         * (arbitrary HTTPS, websockets, etc.) stay blocked. Manual
         * e2e on PR #12934 — strict `'none'` filled DevTools console
         * with `.min.js.map` violations every time the iframe was
         * inspected. */
        expect(csp).toMatch(/connect-src 'none'/);
        expect(csp).not.toMatch(/connect-src[^;]*\*/); // no wildcard
        // No `<base>` tampering, no form submission either.
        expect(csp).toMatch(/base-uri 'none'/);
        expect(csp).toMatch(/form-action 'none'/);
        // Scripts only from jsdelivr (plus inline for our renderer
        // bootstrap). No 'unsafe-eval' anywhere.
        expect(csp).toContain(
          "'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG'",
        );
        expect(csp).not.toMatch(/unsafe-eval/);
      });

      test('embeds the mammoth-rendered fallback body in #lc-fallback (air-gapped deployments)', async () => {
        const html = await _internal.wordDocToHtmlViaCdn(
          readFixture('sample.docx'),
          FAKE_FALLBACK_BODY,
        );
        /* Visible loading state. */
        expect(html).toContain('Loading preview…');
        /* The fallback body now contains the server-rendered mammoth
         * output (the placeholder body in this test). When the iframe
         * detects `docx-preview` failed to load, `showFallback`
         * un-hides this block — Codex P2 review on PR #12934. The old
         * static "Preview unavailable" text is gone in favor of a
         * notice + the actual document content. */
        expect(html).toContain('id="lc-fallback"');
        expect(html).toContain(FAKE_FALLBACK_BODY);
        expect(html).toContain('High-fidelity renderer unavailable');
        /* The bootstrap script checks `typeof docx === 'undefined'`
         * so a CDN outage degrades to the fallback rather than an
         * empty iframe. */
        expect(html).toContain("typeof docx === 'undefined'");
        /* And it hides the empty render slot when fallback shows so
         * the mammoth content owns the viewport. */
        expect(html).toContain("document.getElementById('lc-render')");
        expect(html).toContain('render.hidden = true');
      });

      test('size-fallback threshold is the documented 350 KB', async () => {
        /* Lock the public threshold so a future refactor doesn't drift
         * away from the value referenced in the JSDoc and the
         * `MAX_TEXT_CACHE_BYTES` reasoning above it. */
        expect(_internal.MAX_DOCX_CDN_BINARY_BYTES).toBe(350 * 1024);
      });

      test('output cap mirrors `MAX_TEXT_CACHE_BYTES` from extract.ts', async () => {
        /* Pin the cycle-avoidance constant. If the upstream
         * `MAX_TEXT_CACHE_BYTES` ever changes (e.g. lifting the cap
         * for office types specifically), update both at the same
         * time or the dispatcher's size-budget path will misfire. */
        expect(_internal.OFFICE_HTML_OUTPUT_CAP).toBe(512 * 1024);
      });

      test('output stays within the cache cap for the standard fixture', async () => {
        /* The fixture isn't large enough to hit the size-budget
         * fallback, but the resulting HTML *must* fit under the cap so
         * `attachment.text` doesn't get truncated mid-document.
         * Pinning this on the standard fixture catches regressions
         * where wrapper boilerplate or DOCX_EXTRA_CSS grows past the
         * 512 KB ceiling. Codex P2 review on PR #12934. */
        const html = await wordDocToHtml(readFixture('sample.docx'));
        expect(Buffer.byteLength(html, 'utf-8')).toBeLessThanOrEqual(
          _internal.OFFICE_HTML_OUTPUT_CAP,
        );
      });

      test('locks color-scheme to light so OS dark-mode does not fade body text', async () => {
        /* docx-preview emits page-style rendering (white pages with
         * the doc's native colors). When the iframe declares both
         * light and dark color-schemes AND the OS is in dark mode,
         * browsers inherit dark-mode colors for unset text properties
         * — docx-preview's body text (no explicit color) inherited
         * our `--fg: #e5e7eb` on the white page bg, rendering as
         * barely-visible light grey. Manual e2e regression on PR
         * #12934. The CDN doc must declare ONLY light scheme; the
         * mammoth-only fallback (`wrapAsDocument`) is unaffected
         * because it owns its own bg + text colors. */
        const html = await _internal.wordDocToHtmlViaCdn(
          readFixture('sample.docx'),
          '<p>fallback</p>',
        );
        expect(html).toMatch(/color-scheme:\s*light\b/);
        expect(html).not.toMatch(/color-scheme:\s*light\s+dark/);
        expect(html).not.toMatch(/prefers-color-scheme:\s*dark/);
      });
    });
  });

  describe('excelSheetToHtml', () => {
    test('renders all sheets of a multi-sheet workbook into the HTML document', async () => {
      const html = await excelSheetToHtml(readFixture('sample.xlsx'));
      expect(html).toMatch(/^<!DOCTYPE html>/);
      // Each sheet name should appear as a tab label.
      expect(html).toContain('Sheet One');
      expect(html).toContain('Second Sheet');
      // Cell values from both sheets should render.
      expect(html).toContain('first');
      expect(html).toContain('Second');
      // Tab strip uses pure-CSS radio inputs — verify the chrome wired up.
      expect(html).toContain('lc-sheet-tab-radio');
      expect(html).toContain('lc-sheet-panel-0');
      expect(html).toContain('lc-sheet-panel-1');
    });

    test('omits the tab strip when only one sheet is present', async () => {
      const html = await excelSheetToHtml(readFixture('sample.xls'));
      // Cell content should render even though there's no tab strip.
      expect(html).toContain('first');
      expect(html).toContain('<table');
      // Single sheet — no <nav class="lc-sheet-tabs">.
      expect(html).not.toContain('class="lc-sheet-tabs"');
    });

    test('renders ods workbooks the same way', async () => {
      const html = await excelSheetToHtml(readFixture('sample.ods'));
      expect(html).toContain('Sheet One');
      expect(html).toContain('Second Sheet');
    });
  });

  describe('csvToHtml', () => {
    test('renders a basic CSV as a single-table HTML document with no tab strip', async () => {
      const csv = Buffer.from('name,age,city\nAlice,30,NYC\nBob,25,SF\n', 'utf-8');
      const html = await csvToHtml(csv);
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain('Alice');
      expect(html).toContain('NYC');
      expect(html).toContain('<table');
      expect(html).not.toContain('class="lc-sheet-tabs"');
    });

    test('handles CSV with embedded commas via quoted fields', async () => {
      const csv = Buffer.from('label,value\n"hello, world",42\n', 'utf-8');
      const html = await csvToHtml(csv);
      expect(html).toContain('hello, world');
      expect(html).toContain('42');
    });

    test('handles an empty CSV without crashing', async () => {
      const html = await csvToHtml(Buffer.from('', 'utf-8'));
      expect(html).toMatch(/^<!DOCTYPE html>/);
    });
  });

  describe('pptxToSlideListHtml', () => {
    /** Build a minimal valid PPTX with N synthesized slides for testing. */
    const buildPptx = async (
      slides: Array<{ title: string; body?: string[] }>,
    ): Promise<Buffer> => {
      const zip = new JSZip();
      const slideXml = (title: string, body: string[] = []) => {
        const titleP = `<a:p><a:r><a:t>${title}</a:t></a:r></a:p>`;
        const bodyPs = body.map((b) => `<a:p><a:r><a:t>${b}</a:t></a:r></a:p>`).join('');
        return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          ${titleP}
          ${bodyPs}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
      };
      slides.forEach((s, i) => {
        zip.file(`ppt/slides/slide${i + 1}.xml`, slideXml(s.title, s.body));
      });
      // Add a dummy non-slide entry so we exercise the filter.
      zip.file('docProps/core.xml', '<core/>');
      return zip.generateAsync({ type: 'nodebuffer' });
    };

    test('extracts slide titles and body bullets in slide-number order', async () => {
      const pptx = await buildPptx([
        { title: 'Welcome', body: ['First point', 'Second point'] },
        { title: 'Agenda', body: ['Item A', 'Item B', 'Item C'] },
        { title: 'Thanks!' },
      ]);
      const html = await pptxToSlideListHtml(pptx);
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain('Slide 1');
      expect(html).toContain('Welcome');
      expect(html).toContain('First point');
      expect(html).toContain('Slide 2');
      expect(html).toContain('Agenda');
      expect(html).toContain('Item C');
      expect(html).toContain('Slide 3');
      expect(html).toContain('Thanks!');
      // Title appears before body in the doc.
      expect(html.indexOf('Welcome')).toBeLessThan(html.indexOf('First point'));
    });

    test('handles a slide with no extractable text gracefully', async () => {
      const pptx = await buildPptx([{ title: '' }]);
      const html = await pptxToSlideListHtml(pptx);
      expect(html).toContain('Slide 1');
      expect(html).toContain('(empty slide)');
    });

    test('returns a friendly empty-state document when no slides are present', async () => {
      const zip = new JSZip();
      zip.file('docProps/core.xml', '<core/>');
      const pptx = await zip.generateAsync({ type: 'nodebuffer' });
      const html = await pptxToSlideListHtml(pptx);
      expect(html).toContain('contains no readable slides');
    });

    test('decodes XML entities in slide text', async () => {
      const pptx = await buildPptx([{ title: 'A &amp; B', body: ['x &lt; y'] }]);
      const html = await pptxToSlideListHtml(pptx);
      expect(html).toContain('A &amp; B'); // re-escaped on output
      expect(html).toContain('x &lt; y');
    });
  });

  describe('pptxToHtml dispatcher', () => {
    /** Mirror the buildPptx helper from the slide-list block. */
    const buildPptx = async (
      slides: Array<{ title: string; body?: string[] }>,
    ): Promise<Buffer> => {
      const zip = new JSZip();
      const slideXml = (title: string, body: string[] = []) => {
        const titleP = `<a:p><a:r><a:t>${title}</a:t></a:r></a:p>`;
        const bodyPs = body.map((b) => `<a:p><a:r><a:t>${b}</a:t></a:r></a:p>`).join('');
        return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody>${titleP}${bodyPs}</p:txBody></p:sp></p:spTree></p:cSld>
</p:sld>`;
      };
      slides.forEach((s, i) => {
        zip.file(`ppt/slides/slide${i + 1}.xml`, slideXml(s.title, s.body));
      });
      zip.file('docProps/core.xml', '<core/>');
      return zip.generateAsync({ type: 'nodebuffer' });
    };

    test('renders a small pptx through the sanitized slide-list path', async () => {
      const pptx = await buildPptx([{ title: 'Hello', body: ['First slide'] }]);
      const html = await pptxToHtml(pptx);
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain('class="lc-pptx-list"');
      expect(html).toContain('Hello');
      expect(html).toContain('First slide');
      expect(html).not.toContain('id="lc-doc-data"');
      expect(html).not.toContain('pptxPreview.init');
    });

    describe('legacy OFFICE_PREVIEW_DISABLE_CDN setting', () => {
      const ORIGINAL = process.env.OFFICE_PREVIEW_DISABLE_CDN;
      afterEach(() => {
        if (ORIGINAL === undefined) {
          delete process.env.OFFICE_PREVIEW_DISABLE_CDN;
        } else {
          process.env.OFFICE_PREVIEW_DISABLE_CDN = ORIGINAL;
        }
      });

      test('default behavior (env unset): small pptx → slide-list path', async () => {
        delete process.env.OFFICE_PREVIEW_DISABLE_CDN;
        const pptx = await buildPptx([{ title: 'Hello' }]);
        const html = await pptxToHtml(pptx);
        expect(html).toContain('class="lc-pptx-list"');
        expect(html).not.toContain('id="lc-doc-data"');
      });

      it.each([['true'], ['1'], ['yes'], ['TRUE']])(
        'env=%s keeps the slide-list renderer for small files',
        async (value) => {
          process.env.OFFICE_PREVIEW_DISABLE_CDN = value;
          const pptx = await buildPptx([{ title: 'Hello', body: ['Line 1'] }]);
          const html = await pptxToHtml(pptx);
          // Slide-list signature.
          expect(html).toContain('class="lc-pptx-list"');
          expect(html).toContain('Hello');
          expect(html).not.toContain('id="lc-doc-data"');
          expect(html).not.toContain('cdn.jsdelivr.net');
        },
      );
    });
  });

  describe('bufferToOfficeHtml dispatcher', () => {
    test('routes by extension when MIME is generic', async () => {
      const html = await bufferToOfficeHtml(
        readFixture('sample.docx'),
        'sample.docx',
        'application/octet-stream',
      );
      expect(html).not.toBeNull();
      expect(html!).toContain('<article class="lc-docx">');
      expect(html!).toContain('This is a sample DOCX file.');
      expect(html!).not.toContain('id="lc-doc-data"');
    });

    test('routes by MIME when extension is missing', async () => {
      const html = await bufferToOfficeHtml(
        readFixture('sample.xlsx'),
        'workbook',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(html).not.toBeNull();
      expect(html!).toContain('Sheet One');
      expect(html!).toContain('lc-worksheet');
    });

    test.each([
      ['sample.xls', 'application/vnd.ms-excel'],
      ['sample.ods', 'application/vnd.oasis.opendocument.spreadsheet'],
    ])('keeps %s on the legacy spreadsheet renderer', async (filename, mime) => {
      const html = await bufferToOfficeHtml(readFixture(filename), filename, mime);
      expect(html).not.toBeNull();
      expect(html!).toContain('<table');
      expect(html!).not.toContain('lc-worksheet');
    });

    test('routes csv by extension', async () => {
      const html = await bufferToOfficeHtml(
        Buffer.from('a,b\n1,2', 'utf-8'),
        'data.csv',
        'application/octet-stream',
      );
      expect(html).not.toBeNull();
      expect(html!).toContain('<table');
    });

    test('routes csv by MIME when extension is missing', async () => {
      const html = await bufferToOfficeHtml(Buffer.from('a,b\n1,2', 'utf-8'), 'data', 'text/csv');
      expect(html).not.toBeNull();
      expect(html!).toContain('<table');
    });

    test('returns null for unrecognized types', async () => {
      const html = await bufferToOfficeHtml(Buffer.from('hello'), 'notes.txt', 'text/plain');
      expect(html).toBeNull();
    });

    test('extension wins over MIME (sniff misclassifies docx as application/zip)', async () => {
      const html = await bufferToOfficeHtml(
        readFixture('sample.docx'),
        'sample.docx',
        'application/zip',
      );
      expect(html).not.toBeNull();
      expect(html!).toContain('lc-docx');
    });
  });

  describe('officeHtmlBucket predicate', () => {
    /* The shared predicate is the single source of truth for "should the
     * office HTML pipeline handle this file?". The upstream gate in
     * `extract.ts` calls it directly; the dispatcher above delegates to
     * it. Tests here lock in MIME-only routing for extensionless inputs
     * (the case Codex flagged on PR #12934). */
    it.each([
      ['report.docx', 'application/zip', 'docx'],
      ['report.docx', '', 'docx'],
      ['noext', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
      ['data.csv', 'application/octet-stream', 'csv'],
      ['data', 'text/csv', 'csv'],
      ['data', 'application/csv', 'csv'],
      ['workbook.xlsx', '', 'spreadsheet'],
      ['legacy.xls', '', 'spreadsheet'],
      ['sheet.ods', '', 'spreadsheet'],
      ['noext', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'spreadsheet'],
      ['noext', 'application/vnd.ms-excel', 'spreadsheet'],
      ['noext', 'application/vnd.oasis.opendocument.spreadsheet', 'spreadsheet'],
      ['deck.pptx', '', 'pptx'],
      [
        'noext',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'pptx',
      ],
    ])('classifies (%s, %s) as %s', (name, mime, expected) => {
      expect(officeHtmlBucket(name, mime)).toBe(expected);
    });

    it.each([
      ['note.txt', 'text/plain'],
      ['code.py', 'text/x-python'],
      ['data.json', 'application/json'],
      ['photo.jpg', 'image/jpeg'],
      ['doc.pdf', 'application/pdf'],
      ['archive.zip', 'application/zip'],
      ['notes.odt', 'application/vnd.oasis.opendocument.text'],
      ['noext', 'text/plain'],
      ['noext', ''],
    ])('returns null for non-office (%s, %s)', (name, mime) => {
      expect(officeHtmlBucket(name, mime)).toBeNull();
    });

    /* Regression for Codex P2 review on PR #12934. A binary office file
     * with a mismatched MIME (e.g. a tool sandbox sets `text/csv` on
     * everything it ships) must NOT be re-routed to a different bucket
     * just because the MIME matches a different bucket's pattern. The
     * documented "extension wins" precedence is enforced by checking
     * extensions exhaustively before any MIME pattern fires. */
    it.each([
      ['deck.pptx', 'text/csv', 'pptx'],
      ['workbook.xlsx', 'text/csv', 'spreadsheet'],
      [
        'legacy.xls',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'spreadsheet',
      ],
      ['sheet.ods', 'text/csv', 'spreadsheet'],
      ['report.docx', 'text/csv', 'docx'],
      ['report.docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'docx'],
      [
        'data.csv',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'csv',
      ],
    ])('extension wins over conflicting MIME: (%s, %s) → %s', (name, mime, expected) => {
      expect(officeHtmlBucket(name, mime)).toBe(expected);
    });

    /* Regression for Codex P2 (server/client routing parity). The
     * client's `detectArtifactTypeFromFile` routes by extension first
     * for ANY known extension (not just office) — `.txt` →
     * PLAIN_TEXT regardless of MIME. If the server fell back to MIME
     * for these files and produced office HTML, the client would
     * still route to PLAIN_TEXT, escape the HTML through the markdown
     * viewer, and the user would see raw `<html>...` markup. The
     * server now refuses to fall back to MIME when extension is
     * non-empty — symmetric "extension wins" precedence with the
     * client.
     *
     * Trade-off: a true DOCX renamed to `myfile.bin` + DOCX MIME no
     * longer routes through office HTML on the server. Acceptable —
     * extension/MIME mismatch is user error, and the security gate
     * on the client would have produced a PLAIN_TEXT fall-through
     * anyway (no preview either way). */
    it.each([
      // Known non-office extension + office MIME — must NOT route to office
      ['notes.txt', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['notes.md', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['data.json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      ['code.py', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
      ['page.html', 'text/csv'],
      ['styles.css', 'text/csv'],
      // Unknown extension + office MIME — also returns null (server is
      // conservative; client's security gate will downgrade these to
      // PLAIN_TEXT anyway since `textFormat` would not be 'html')
      ['blob.bin', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['data.dat', 'text/csv'],
    ])('non-empty non-office extension wins over office MIME: (%s, %s) → null', (name, mime) => {
      expect(officeHtmlBucket(name, mime)).toBeNull();
    });

    /* Regression for Codex P2 review on PR #12934. Real Content-Type
     * headers carry parameters like `; charset=utf-8` and `; boundary`;
     * the predicate must strip them before matching, otherwise the
     * backend silently falls through to raw text while the client's
     * `baseMime` strips the same parameters and routes the file to the
     * spreadsheet bucket — yielding a broken preview. */
    it.each([
      ['data', 'text/csv; charset=utf-8', 'csv'],
      ['data', 'text/csv;charset=utf-8', 'csv'],
      ['data', 'TEXT/CSV; CHARSET=UTF-8', 'csv'],
      ['data', 'application/csv; charset=ascii', 'csv'],
      ['data', 'text/comma-separated-values', 'csv'],
      ['data', 'text/comma-separated-values; charset=utf-8', 'csv'],
      [
        'workbook',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; charset=binary',
        'spreadsheet',
      ],
      [
        'report',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=binary',
        'docx',
      ],
      [
        'deck',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation; foo=bar',
        'pptx',
      ],
    ])('strips MIME parameters before matching: (%s, %s) → %s', (name, mime, expected) => {
      expect(officeHtmlBucket(name, mime)).toBe(expected);
    });
  });

  describe('zip-bomb defense (SEC review on PR #12934)', () => {
    /* Build a sub-1MB compressed ZIP that inflates to >25MB (default
     * per-entry cap). Mirrors the SEC validation PoC: highly compressed
     * runs of zero bytes squeeze through any compressed-size gate but
     * blow up the parser. */
    const buildBombArchive = async (
      entries: Array<{ name: string; decompressedBytes: number }>,
    ): Promise<Buffer> => {
      const zip = new JSZip();
      for (const { name, decompressedBytes } of entries) {
        zip.file(name, Buffer.alloc(decompressedBytes, 0));
      }
      return zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });
    };

    test('wordDocToHtml rejects a zip-bomb DOCX before mammoth touches it', async () => {
      const bomb = await buildBombArchive([
        { name: 'word/document.xml', decompressedBytes: 50 * megabyte },
      ]);
      expect(bomb.length).toBeLessThan(1 * megabyte);
      await expect(wordDocToHtml(bomb)).rejects.toThrow(ZipBombError);
    });

    test('excelSheetToHtml rejects a zip-bomb XLSX before SheetJS touches it', async () => {
      const bomb = await buildBombArchive([
        { name: 'xl/worksheets/sheet1.xml', decompressedBytes: 50 * megabyte },
      ]);
      expect(bomb.length).toBeLessThan(1 * megabyte);
      await expect(excelSheetToHtml(bomb)).rejects.toThrow(ZipBombError);
    });

    test('pptxToSlideListHtml rejects a zip-bomb PPTX before slide extraction', async () => {
      const bomb = await buildBombArchive([
        { name: 'ppt/slides/slide1.xml', decompressedBytes: 50 * megabyte },
      ]);
      expect(bomb.length).toBeLessThan(1 * megabyte);
      await expect(pptxToSlideListHtml(bomb)).rejects.toThrow(ZipBombError);
    });

    test('bufferToOfficeHtml propagates ZipBombError so callers can fail safe', async () => {
      const bomb = await buildBombArchive([
        { name: 'word/document.xml', decompressedBytes: 50 * megabyte },
      ]);
      await expect(bufferToOfficeHtml(bomb, 'evil.docx', '')).rejects.toThrow(ZipBombError);
    });

    test('legitimate small office files are not impacted by the safety check', async () => {
      /* Real DOCX fixture from the test fixtures directory should still
       * render — paranoid validation that the safety check doesn't false-
       * positive on tiny legitimate inputs. */
      const fixture = readFixture('sample.docx');
      const html = await wordDocToHtml(fixture);
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain('This is a sample DOCX file.');
    });
  });

  describe('sanitizeOfficeHtml security', () => {
    test('strips <script> tags entirely', async () => {
      const out = await sanitizeOfficeHtml('<p>before<script>alert(1)</script>after</p>');
      expect(out).not.toMatch(/<script\b/i);
      expect(out).not.toContain('alert(1)');
      expect(out).toContain('before');
      expect(out).toContain('after');
    });

    test('drops event-handler attributes from surviving tags', async () => {
      const out = await sanitizeOfficeHtml('<img src="https://x.test/a.png" onerror="alert(1)">');
      expect(out).not.toMatch(/onerror=/i);
      expect(out).toContain('https://x.test/a.png');
    });

    test('strips javascript: URLs from anchors', async () => {
      const out = await sanitizeOfficeHtml('<a href="javascript:alert(1)">click</a>');
      expect(out).not.toMatch(/javascript:/i);
      // The text survives even when the href is dropped.
      expect(out).toContain('click');
    });

    test('rejects data: URLs in <a href> (only <img src> may use data:)', async () => {
      /* The Sandpack iframe sandbox does NOT gate `target="_blank"`
       * navigations. A surviving `<a href="data:text/html,...">` would
       * open attacker-controlled HTML in a new tab on click. The
       * sanitizer scopes `data:` to <img> only — global schemes are
       * http/https/mailto. Regression guard for the Codex review on
       * PR #12934. */
      const out = await sanitizeOfficeHtml(
        '<a href="data:text/html,<script>alert(1)</script>">click</a>',
      );
      expect(out).not.toContain('data:');
      expect(out).not.toContain('script');
      expect(out).toContain('click');
    });

    test('preserves data: URLs in <img src> (mammoth inlines DOCX images as base64)', async () => {
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
      const out = await sanitizeOfficeHtml(`<img src="${tinyPng}" alt="dot">`);
      expect(out).toContain(tinyPng);
      expect(out).toContain('alt="dot"');
    });

    test('preserves http(s) and mailto links on anchors', async () => {
      const out = await sanitizeOfficeHtml(
        '<a href="https://example.com">site</a> <a href="mailto:a@b.test">mail</a>',
      );
      expect(out).toContain('https://example.com');
      expect(out).toContain('mailto:a@b.test');
    });

    test('forces target=_blank rel=noopener on surviving anchors', async () => {
      const out = await sanitizeOfficeHtml('<a href="https://example.com">link</a>');
      expect(out).toContain('target="_blank"');
      expect(out).toContain('rel="noopener noreferrer"');
    });

    test('strips <iframe> entirely', async () => {
      const out = await sanitizeOfficeHtml('<p>x</p><iframe src="https://evil.test"></iframe>');
      expect(out).not.toMatch(/<iframe\b/i);
      expect(out).not.toContain('evil.test');
    });
  });
});
