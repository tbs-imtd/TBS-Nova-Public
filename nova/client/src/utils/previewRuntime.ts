export const SITE_NAVIGATION_MESSAGE = 'nova-generated-site:navigate';

export const SITE_HREF_ATTRIBUTE = 'data-nova-site-href';

const INITIAL_HASH_ATTRIBUTE = 'data-nova-initial-hash';

/**
 * Inline runtime shared by every sandboxed artifact preview.
 *
 * `srcdoc` documents inherit the embedder's Content-Security-Policy, so a nonce minted here can
 * never satisfy the app policy. {@link PREVIEW_RUNTIME_HASH} is allow-listed instead, which means
 * this source must stay byte-stable: nothing may be interpolated into it, per-document values are
 * read from script attributes, and line endings are normalized so Windows checkouts hash the same
 * bytes as CI.
 */
export const PREVIEW_RUNTIME_SOURCE = `
(function () {
  var LINK_SELECTOR = 'a[href],area[href],a[data-nova-site-href],area[data-nova-site-href]';
  var runtimeScript = document.currentScript;
  function decodeFragment(value) {
    try {
      return decodeURIComponent(value);
    } catch (error) {
      return value;
    }
  }
  function scrollToFragment(fragment) {
    if (!fragment) {
      scrollTo(0, 0);
      return;
    }
    var target = document.getElementById(fragment);
    if (!target) {
      try {
        target = document.querySelector('[name="' + CSS.escape(fragment) + '"]');
      } catch (error) {
        target = null;
      }
    }
    if (target) {
      target.scrollIntoView();
    }
  }
  function onActivate(event) {
    if (event.defaultPrevented) {
      return;
    }
    var node = event.target;
    var link = node && node.closest ? node.closest(LINK_SELECTOR) : null;
    if (!link) {
      return;
    }
    event.preventDefault();
    var siteHref = link.getAttribute('data-nova-site-href');
    if (siteHref) {
      parent.postMessage({ type: 'nova-generated-site:navigate', href: siteHref }, '*');
      return;
    }
    var href = (link.getAttribute('href') || '').trim();
    if (href.charAt(0) === '#') {
      scrollToFragment(decodeFragment(href.slice(1)));
    }
  }
  document.addEventListener('click', onActivate, true);
  document.addEventListener('auxclick', onActivate, true);
  var initialHash = runtimeScript ? runtimeScript.getAttribute('data-nova-initial-hash') || '' : '';
  if (!initialHash) {
    return;
  }
  document.addEventListener('DOMContentLoaded', function () {
    scrollToFragment(decodeFragment(initialHash));
  }, { once: true });
})();`.replace(/\r\n/g, '\n');

/**
 * SHA-256 of {@link PREVIEW_RUNTIME_SOURCE}, allow-listed by the app CSP so previews keep working
 * behind the inherited policy. `previewRuntime.test.ts` fails when the source and the deployed
 * policies drift apart.
 */
export const PREVIEW_RUNTIME_HASH = 'sha256-4hzAplcRTLXAlDifbXGUzwukHWVHFBG2v3bpQP+W6Aw=';

/** Prepends the link-containment runtime so it runs before any generated markup is parsed. */
export function prependPreviewRuntime(documentNode: Document, initialHash = ''): void {
  const fragment = initialHash.startsWith('#') ? initialHash.slice(1) : initialHash;
  const runtime = documentNode.createElement('script');
  if (fragment) {
    runtime.setAttribute(INITIAL_HASH_ATTRIBUTE, fragment);
  }
  runtime.textContent = PREVIEW_RUNTIME_SOURCE;
  documentNode.head.prepend(runtime);
}

/** Strips activation behaviour that would open or navigate away from the preview frame. */
export function neutralizeLinkTargets(documentNode: Document): void {
  documentNode.querySelectorAll('a, area').forEach((link) => {
    link.removeAttribute('target');
    link.removeAttribute('ping');
    link.removeAttribute('download');
  });
}
