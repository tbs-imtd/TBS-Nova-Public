/** SHA-256 of the artifact preview runtime in `client/src/utils/previewRuntime.ts`. Sandboxed
 * `srcdoc` previews inherit this policy, so the runtime cannot execute unless it is listed here.
 * Keep in sync with the nginx policies; `previewRuntime.test.ts` guards against drift. */
const PREVIEW_RUNTIME_HASH = 'sha256-4hzAplcRTLXAlDifbXGUzwukHWVHFBG2v3bpQP+W6Aw=';

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' '${PREVIEW_RUNTIME_HASH}' https://cdn.jsdelivr.net`,
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https://graph.microsoft.com https://*.microsoft.com",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "frame-src 'self'",
  "connect-src 'self' https://login.microsoftonline.com https://*.microsoft.com https://cdn.jsdelivr.net",
].join('; ');

function securityHeaders(_req, res, next) {
  res.set({
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
    'Content-Security-Policy': contentSecurityPolicy,
    'Cross-Origin-Embedder-Policy': 'unsafe-none',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'X-XSS-Protection': '1; mode=block',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
}

module.exports = {
  contentSecurityPolicy,
  securityHeaders,
};
