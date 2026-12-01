import {
  neutralizeLinkTargets,
  prependPreviewRuntime,
  PREVIEW_RUNTIME_HASH,
} from './previewRuntime';

const LOCAL_SCRIPT_PATHS = new Map([
  [
    '/artifact-runtime/vendor/jszip/3.10.1/jszip.min.js',
    'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG',
  ],
  [
    '/artifact-runtime/vendor/docx-preview/0.3.7/docx-preview.min.js',
    'sha384-Fw+ZM2MtvxCe867uRzZY5GtGP+gs0NLvrlJS768RZWuKhOHMN4Fln3i3gMt1NSyQ',
  ],
]);

const LEGACY_SCRIPT_PATHS = new Map([
  [
    'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    '/artifact-runtime/vendor/jszip/3.10.1/jszip.min.js',
  ],
  [
    'https://cdn.jsdelivr.net/npm/docx-preview@0.3.7/dist/docx-preview.min.js',
    '/artifact-runtime/vendor/docx-preview/0.3.7/docx-preview.min.js',
  ],
]);

function createOfficePreviewCsp(nonce: string): string {
  return [
    "default-src 'none'",
    `script-src ${Array.from(LOCAL_SCRIPT_PATHS.values(), (hash) => `'${hash}'`).join(' ')} '${PREVIEW_RUNTIME_HASH}' 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "navigate-to 'none'",
  ].join('; ');
}

function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isTrustedInlineScript(script: HTMLScriptElement): boolean {
  if (script.id === 'lc-doc-data' && script.type === 'application/octet-stream;base64') {
    return true;
  }
  const code = script.textContent ?? '';
  const docxController =
    code.includes('docx.renderAsync') &&
    code.includes("document.getElementById('lc-doc-data')") &&
    code.includes("showFallback('renderer-not-loaded')");
  return code.trimStart().startsWith('(function () {') && docxController;
}

export function normalizeOfficePreviewHtml(content: string): string {
  const documentNode = new DOMParser().parseFromString(content, 'text/html');
  const nonce = createNonce();
  const scripts = Array.from(documentNode.querySelectorAll('script'));
  const isLegacyPptxPreview = scripts.some((script) =>
    (script.textContent ?? '').includes('pptxPreview.init'),
  );
  const isBrowserRenderedDocx = scripts.some((script) =>
    (script.textContent ?? '').includes('docx.renderAsync'),
  );
  const useEmbeddedFallback =
    (isLegacyPptxPreview || isBrowserRenderedDocx) &&
    documentNode.getElementById('lc-fallback') != null;

  if (useEmbeddedFallback) {
    documentNode.getElementById('lc-render')?.remove();
    documentNode.getElementById('lc-doc-data')?.remove();
    documentNode.getElementById('lc-fallback-notice')?.remove();
    documentNode.getElementById('lc-fallback')?.removeAttribute('hidden');
  }

  documentNode.querySelectorAll('script').forEach((script) => {
    if (useEmbeddedFallback) {
      script.remove();
      return;
    }
    const source = script.getAttribute('src');
    if (!source) {
      if (!isTrustedInlineScript(script)) {
        script.remove();
      } else if (script.type !== 'application/octet-stream;base64') {
        script.setAttribute('nonce', nonce);
      }
      return;
    }
    const localSource = LEGACY_SCRIPT_PATHS.get(source) ?? source;
    const integrity = LOCAL_SCRIPT_PATHS.get(localSource);
    if (!integrity) {
      script.remove();
      return;
    }
    script.setAttribute('src', localSource);
    script.setAttribute('integrity', integrity);
    script.setAttribute('crossorigin', 'anonymous');
  });

  documentNode.querySelectorAll('*').forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      if (attribute.name.toLowerCase().startsWith('on')) {
        element.removeAttribute(attribute.name);
      }
    });
  });

  documentNode.querySelectorAll('meta[http-equiv]').forEach((meta) => {
    if (meta.getAttribute('http-equiv')?.toLowerCase() === 'content-security-policy') {
      meta.remove();
    }
  });

  neutralizeLinkTargets(documentNode);
  prependPreviewRuntime(documentNode);

  const csp = documentNode.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', createOfficePreviewCsp(nonce));
  documentNode.head.prepend(csp);
  return `<!DOCTYPE html>\n${documentNode.documentElement.outerHTML}`;
}
