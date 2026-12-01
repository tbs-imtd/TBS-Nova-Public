import { normalizeOfficePreviewHtml } from '~/utils/officePreview';
import { PREVIEW_RUNTIME_HASH, PREVIEW_RUNTIME_SOURCE } from '~/utils/previewRuntime';

describe('normalizeOfficePreviewHtml', () => {
  test('rewrites recognized legacy renderer scripts locally', () => {
    const html = normalizeOfficePreviewHtml(`<!doctype html><html><head>
      <script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"></script>
      <script src="https://cdn.jsdelivr.net/npm/docx-preview@0.3.7/dist/docx-preview.min.js"></script>
      </head><body><script>(function () {
        document.getElementById('lc-doc-data');
        showFallback('renderer-not-loaded');
        docx.renderAsync(buffer, target);
      })();</script></body></html>`);
    expect(html).toContain('/artifact-runtime/vendor/jszip/3.10.1/jszip.min.js');
    expect(html).toContain('/artifact-runtime/vendor/docx-preview/0.3.7/docx-preview.min.js');
    expect(html).not.toContain('cdn.jsdelivr.net');
    expect(html).toContain('integrity="sha384-');
    expect(html).toMatch(/nonce="[a-f0-9]{32}"/);
    expect(html).not.toMatch(/script-src[^;]+'unsafe-inline'/);
  });

  test('removes inline event handlers from historical previews', () => {
    const html = normalizeOfficePreviewHtml(
      '<html><head></head><body onload="fetch(\'https://evil.example\')"><p onclick="alert(1)">Preview</p></body></html>',
    );
    expect(html).not.toContain('onload=');
    expect(html).not.toContain('onclick=');
  });

  test('removes unknown external and inline scripts', () => {
    const html = normalizeOfficePreviewHtml(`<!doctype html><html><head>
      <script src="https://evil.example/payload.js"></script>
      </head><body><script>fetch('https://evil.example')</script><p>Safe</p></body></html>`);
    const documentNode = new DOMParser().parseFromString(html, 'text/html');
    const scripts = documentNode.querySelectorAll('script');

    expect(html).not.toContain('evil.example');
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.textContent).toBe(PREVIEW_RUNTIME_SOURCE);
    expect(html).toContain(`'${PREVIEW_RUNTIME_HASH}'`);
    expect(html).toContain('Safe');
  });

  test('contains document hyperlinks inside the preview frame', () => {
    const html = normalizeOfficePreviewHtml(
      '<html><body><a href="https://example.com" target="_blank">Link</a></body></html>',
    );
    const link = new DOMParser().parseFromString(html, 'text/html').querySelector('a');

    expect(link?.hasAttribute('target')).toBe(false);
  });

  test('converts historical PPTX previews to their embedded slide-list fallback', () => {
    const html = normalizeOfficePreviewHtml(`<!doctype html><html><head>
      <script src="/artifact-runtime/vendor/pptx-preview/1.0.7/pptx-preview.umd.js"></script>
      </head><body>
      <div id="lc-render">Renderer</div>
      <div id="lc-fallback" hidden><p id="lc-fallback-notice">Unavailable</p><ol><li>Slide text</li></ol></div>
      <script id="lc-doc-data" type="application/octet-stream;base64">ZGVjaw==</script>
      <script>(function () { pptxPreview.init(container); })();</script>
      </body></html>`);
    expect(html).toContain('Slide text');
    expect(html).not.toContain('pptx-preview');
    expect(html).not.toContain('pptxPreview.init');
    expect(html).not.toContain('lc-doc-data');
    expect(html).not.toContain('lc-render');
    expect(html).not.toMatch(/id="lc-fallback"[^>]*hidden/);
  });

  test('converts browser-rendered DOCX previews to their embedded static fallback', () => {
    const html = normalizeOfficePreviewHtml(`<!doctype html><html><head>
      <script src="/artifact-runtime/vendor/jszip/3.10.1/jszip.min.js"></script>
      <script src="/artifact-runtime/vendor/docx-preview/0.3.7/docx-preview.min.js"></script>
      </head><body>
      <div id="lc-render">Loading preview…</div>
      <div id="lc-fallback" hidden><p id="lc-fallback-notice">Unavailable</p><article>Document text</article></div>
      <script id="lc-doc-data" type="application/octet-stream;base64">ZGVjaw==</script>
      <script>(function () { docx.renderAsync(bytes, document.getElementById('lc-render')); showFallback('renderer-not-loaded'); })();</script>
      </body></html>`);
    expect(html).toContain('Document text');
    expect(html).not.toContain('Loading preview');
    expect(html).not.toContain('docx-preview');
    expect(html).not.toContain('docx.renderAsync');
    expect(html).not.toContain('lc-doc-data');
    expect(html).not.toMatch(/id="lc-fallback"[^>]*hidden/);
  });

  test('installs a no-network content security policy', () => {
    const html = normalizeOfficePreviewHtml('<html><head></head><body>Preview</body></html>');
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("frame-src 'none'");
    expect(html).toContain("object-src 'none'");
  });
});
