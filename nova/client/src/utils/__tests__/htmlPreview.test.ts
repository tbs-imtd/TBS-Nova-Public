import {
  normalizeInteractiveHtmlPreview,
  normalizeInteractiveSitePreview,
  resolveGeneratedSiteNavigation,
} from '../htmlPreview';
import { PREVIEW_RUNTIME_HASH, PREVIEW_RUNTIME_SOURCE } from '../previewRuntime';

describe('normalizeInteractiveHtmlPreview', () => {
  test('removes generated scripts and event handlers while allowing only the navigation runtime', () => {
    const html = normalizeInteractiveHtmlPreview(`
      <html><head><meta http-equiv="refresh" content="0;https://example.com"></head>
      <body onload="window.ready = true">
        <button onclick="document.body.dataset.clicked = 'yes'">Run</button>
        <script>document.body.dataset.script = 'yes'</script>
      </body></html>
    `);

    const documentNode = new DOMParser().parseFromString(html, 'text/html');
    const scripts = documentNode.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.textContent).toBe(PREVIEW_RUNTIME_SOURCE);
    expect(documentNode.querySelector('[onclick], [onload]')).toBeNull();
    expect(html).not.toContain("document.body.dataset.script = 'yes'");
    expect(html).toContain(`script-src '${PREVIEW_RUNTIME_HASH}'`);
    expect(html).not.toContain("script-src 'unsafe-inline'");
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("form-action 'none'");
    expect(html).toContain("frame-src 'none'");
    expect(html).not.toContain('http-equiv="refresh"');
  });

  test('removes external resources and nested browsing contexts', () => {
    const html = normalizeInteractiveHtmlPreview(`
      <link rel="stylesheet" href="https://cdn.example.com/app.css">
      <script src="https://cdn.example.com/app.js"></script>
      <img src="https://example.com/tracker.png" srcset="https://example.com/2x.png 2x">
      <iframe src="https://example.com"></iframe>
      <a href="data:text/html,escaped">Leave preview</a>
      <img src="data:image/png;base64,AA==">
    `);

    expect(html).not.toContain('https://');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('srcset');
    expect(html).not.toContain('data:text/html,escaped');
    expect(html).toContain('data:image/png;base64,AA==');
  });

  test('inlines local styles, removes local scripts, and marks internal page links', () => {
    const files = {
      'pages/about.html': '<p>About</p>',
      'assets/styles.css': 'body { color: rebeccapurple; }',
      'assets/app.js': "document.body.dataset.loaded = 'yes';",
      'index.html': '',
    };
    const html = normalizeInteractiveSitePreview({
      content: `
        <link rel="stylesheet" href="../assets/styles.css">
        <script src="../assets/app.js"></script>
        <a href="/pages/about.html#team">About</a>
      `,
      currentPath: 'pages/index.html',
      files,
    });

    expect(html).toContain('data-nova-site-file="assets/styles.css"');
    expect(html).toContain('body { color: rebeccapurple; }');
    expect(html).not.toContain('data-nova-site-file="assets/app.js"');
    expect(html).not.toContain("document.body.dataset.loaded = 'yes';");
    expect(html).toContain('data-nova-site-href="/pages/about.html#team"');
    expect(html).not.toContain('src="../assets/app.js"');
    expect(html).not.toContain('href="../assets/styles.css"');
  });

  test('keeps stylesheet end tags inert when the serialized preview is reparsed', () => {
    const html = normalizeInteractiveSitePreview({
      content: '<link rel="stylesheet" href="styles.css"><main>Safe</main>',
      currentPath: 'index.html',
      files: {
        'index.html': '',
        'styles.css':
          'body{} </style><meta http-equiv="refresh" content="0;https://example.com"><a href="https://example.com">Leave</a>',
      },
    });
    const reparsed = new DOMParser().parseFromString(html, 'text/html');

    expect(reparsed.querySelector('meta[http-equiv="refresh"]')).toBeNull();
    expect(reparsed.querySelector('a')).toBeNull();
    expect(reparsed.querySelector('style')?.textContent).toContain('<\\/style>');
  });

  test('carries navigation fragments as inert data without altering the hashed runtime', () => {
    const html = normalizeInteractiveSitePreview({
      content: '<main>Safe</main>',
      currentPath: 'index.html',
      files: { 'index.html': '' },
      initialHash: '#</script><meta http-equiv="refresh" content="0;https://example.com"><script>',
    });
    const reparsed = new DOMParser().parseFromString(html, 'text/html');
    const runtime = reparsed.querySelector('script');

    expect(reparsed.querySelectorAll('script')).toHaveLength(1);
    expect(reparsed.querySelector('meta[http-equiv="refresh"]')).toBeNull();
    expect(runtime?.textContent).toBe(PREVIEW_RUNTIME_SOURCE);
    expect(runtime?.getAttribute('data-nova-initial-hash')).toContain('</script>');
  });

  test('resolves common internal page URL forms and blocks escapes', () => {
    const files = {
      'index.html': '',
      'about.html': '',
      'about us.html': '',
      'docs/index.html': '',
      'legacy.htm': '',
      'nested/page.html': '',
    };

    expect(resolveGeneratedSiteNavigation(files, 'index.html', '/about')).toEqual({
      path: 'about.html',
      hash: '',
    });
    expect(resolveGeneratedSiteNavigation(files, 'index.html', 'about%20us.html')).toEqual({
      path: 'about us.html',
      hash: '',
    });
    expect(resolveGeneratedSiteNavigation(files, 'nested/page.html', '../docs/')).toEqual({
      path: 'docs/index.html',
      hash: '',
    });
    expect(resolveGeneratedSiteNavigation(files, 'nested/page.html', '#details')).toEqual({
      path: 'nested/page.html',
      hash: '#details',
    });
    expect(resolveGeneratedSiteNavigation(files, 'index.html', 'legacy')).toEqual({
      path: 'legacy.htm',
      hash: '',
    });
    expect(resolveGeneratedSiteNavigation(files, 'index.html', '../about.html')).toBeNull();
    expect(resolveGeneratedSiteNavigation(files, 'index.html', 'https://example.com')).toBeNull();
  });

  test('removes unresolved navigation, forms, and external resource references', () => {
    const html = normalizeInteractiveSitePreview({
      content: `
        <form action="https://example.com/collect" method="post"><input name="secret"></form>
        <a href="missing.html">Missing</a>
        <script src="https://example.com/app.js"></script>
        <link rel="stylesheet" href="https://example.com/app.css">
      `,
      currentPath: 'index.html',
      files: { 'index.html': '' },
    });

    expect(html).not.toContain('https://example.com');
    expect(html).not.toContain('action=');
    expect(html).not.toContain('method=');
    expect(html).not.toContain('href="missing.html"');
  });

  test('removes classic, deferred, module, and inline generated scripts', () => {
    const html = normalizeInteractiveSitePreview({
      content: `
        <head>
          <script defer src="first.js"></script>
          <script type="module" src="second.js"></script>
        </head>
        <body onload="location.href = 'https://example.com'">
          <main id="later">Ready</main>
          <script>location.href = 'https://example.com'</script>
        </body>
      `,
      currentPath: 'index.html',
      files: {
        'index.html': '',
        'first.js': "document.body.dataset.first = 'yes';",
        'second.js': "document.body.dataset.second = 'yes';",
      },
    });

    const documentNode = new DOMParser().parseFromString(html, 'text/html');
    expect(documentNode.querySelectorAll('script')).toHaveLength(1);
    expect(documentNode.querySelector('[onload]')).toBeNull();
    expect(html).not.toContain('first.js');
    expect(html).not.toContain('second.js');
    expect(html).not.toContain("location.href = 'https://example.com'");
  });
});
