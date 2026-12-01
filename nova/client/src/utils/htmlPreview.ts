import {
  neutralizeLinkTargets,
  prependPreviewRuntime,
  PREVIEW_RUNTIME_HASH,
  SITE_HREF_ATTRIBUTE,
} from './previewRuntime';

const URL_ATTRIBUTES = ['src', 'poster'] as const;

const HTML_EXTENSION = /\.html?$/i;
const EXPLICIT_SCHEME = /^[a-z][a-z\d+.-]*:/i;

export interface ResolvedSiteNavigation {
  path: string;
  hash: string;
}

function isOfflineUrl(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized === '' ||
    normalized.startsWith('#') ||
    normalized.startsWith('data:') ||
    normalized.startsWith('blob:')
  );
}

function createOfflineHtmlCsp(): string {
  return [
    "default-src 'none'",
    `script-src '${PREVIEW_RUNTIME_HASH}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    'font-src data:',
    "worker-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "object-src 'none'",
    "manifest-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

function escapeSerializedStyleContent(content: string): string {
  return content.replace(/<\/style/gi, '<\\/style');
}

function normalizeResolvedPath(fromPath: string, pathname: string): string | null {
  const rootRelative = pathname.startsWith('/');
  const base = rootRelative ? [] : fromPath.split('/').slice(0, -1);
  const segments = pathname.replace(/\\/g, '/').split('/');

  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (base.length === 0) {
        return null;
      }
      base.pop();
      continue;
    }
    base.push(segment);
  }

  return base.join('/');
}

/** Resolve a same-site URL against an entry in the generated file bundle. */
export function resolveGeneratedSiteNavigation(
  files: Readonly<Record<string, string>>,
  fromPath: string,
  href: string,
): ResolvedSiteNavigation | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('//') || EXPLICIT_SCHEME.test(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('#')) {
    return { path: fromPath, hash: trimmed };
  }

  const hashIndex = trimmed.indexOf('#');
  const hash = hashIndex >= 0 ? trimmed.slice(hashIndex) : '';
  const withoutHash = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const queryIndex = withoutHash.indexOf('?');
  const encodedPath = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  let pathname: string;
  try {
    pathname = decodeURIComponent(encodedPath);
  } catch {
    return null;
  }

  const normalized = normalizeResolvedPath(fromPath, pathname);
  if (normalized == null) {
    return null;
  }

  const candidates = pathname.endsWith('/')
    ? [
        `${normalized}${normalized ? '/' : ''}index.html`,
        `${normalized}${normalized ? '/' : ''}index.htm`,
      ]
    : [
        normalized,
        ...(normalized && !/\.[^/]+$/.test(normalized)
          ? [
              `${normalized}.html`,
              `${normalized}.htm`,
              `${normalized}/index.html`,
              `${normalized}/index.htm`,
            ]
          : []),
      ];
  const path = candidates.find((candidate) => Object.hasOwn(files, candidate));
  return path ? { path, hash } : null;
}

function removeUnsafeDocumentFeatures(documentNode: Document): void {
  documentNode
    .querySelectorAll('base, iframe, frame, frameset, object, embed')
    .forEach((element) => element.remove());
  documentNode.querySelectorAll('meta[http-equiv]').forEach((meta) => {
    const directive = meta.getAttribute('http-equiv')?.toLowerCase();
    if (directive === 'content-security-policy' || directive === 'refresh') {
      meta.remove();
    }
  });
  documentNode.querySelectorAll('form').forEach((form) => {
    form.removeAttribute('action');
    form.removeAttribute('method');
  });
  documentNode.querySelectorAll('script').forEach((script) => script.remove());
}

function inlineSiteStyles(
  documentNode: Document,
  currentPath: string,
  files: Readonly<Record<string, string>>,
): void {
  documentNode.querySelectorAll('link').forEach((link) => {
    const href = link.getAttribute('href') ?? '';
    const resolved = resolveGeneratedSiteNavigation(files, currentPath, href);
    if (!link.relList.contains('stylesheet') || !resolved || !/\.css$/i.test(resolved.path)) {
      link.remove();
      return;
    }
    const style = documentNode.createElement('style');
    style.setAttribute('data-nova-site-file', resolved.path);
    style.textContent = escapeSerializedStyleContent(files[resolved.path]);
    link.replaceWith(style);
  });
}

function normalizeLinks(
  documentNode: Document,
  currentPath: string,
  files: Readonly<Record<string, string>>,
): void {
  documentNode.querySelectorAll('a[href], area[href]').forEach((link) => {
    const href = link.getAttribute('href') ?? '';
    if (href.trim().startsWith('#')) {
      return;
    }
    const resolved = resolveGeneratedSiteNavigation(files, currentPath, href);
    if (!resolved || !HTML_EXTENSION.test(resolved.path)) {
      link.removeAttribute('href');
      return;
    }
    link.setAttribute(SITE_HREF_ATTRIBUTE, href);
    link.setAttribute('href', resolved.hash || '#');
  });
}

/** Build one page of an interactive, multi-file, network-isolated site preview. */
export function normalizeInteractiveSitePreview({
  content,
  currentPath,
  files,
  initialHash = '',
}: {
  content: string;
  currentPath: string;
  files: Readonly<Record<string, string>>;
  initialHash?: string;
}): string {
  const documentNode = new DOMParser().parseFromString(content, 'text/html');
  removeUnsafeDocumentFeatures(documentNode);
  inlineSiteStyles(documentNode, currentPath, files);
  normalizeLinks(documentNode, currentPath, files);
  neutralizeLinkTargets(documentNode);

  documentNode.querySelectorAll('*').forEach((element) => {
    element.removeAttribute('srcset');
    element.removeAttribute('xlink:href');
    Array.from(element.attributes).forEach((attribute) => {
      if (attribute.name.toLowerCase().startsWith('on')) {
        element.removeAttribute(attribute.name);
      }
    });
    for (const attribute of URL_ATTRIBUTES) {
      const value = element.getAttribute(attribute);
      if (value != null && !isOfflineUrl(value)) {
        element.removeAttribute(attribute);
      }
    }
  });

  prependPreviewRuntime(documentNode, initialHash);

  const csp = documentNode.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', createOfflineHtmlCsp());
  documentNode.head.prepend(csp);

  return `<!DOCTYPE html>\n${documentNode.documentElement.outerHTML}`;
}

/** Constrains generated HTML to an interactive but network-isolated iframe document. */
export function normalizeInteractiveHtmlPreview(content: string): string {
  return normalizeInteractiveSitePreview({
    content,
    currentPath: 'index.html',
    files: { 'index.html': content },
  });
}
