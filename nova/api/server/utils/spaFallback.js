const path = require('path');

const staticAssetExtensions = new Set([
  '.aac',
  '.avif',
  '.bmp',
  '.css',
  '.gif',
  '.ico',
  '.jpeg',
  '.jpg',
  '.js',
  '.json',
  '.m4a',
  '.map',
  '.mp3',
  '.mp4',
  '.ogg',
  '.otf',
  '.png',
  '.svg',
  '.ttf',
  '.txt',
  '.wav',
  '.webm',
  '.webmanifest',
  '.webp',
  '.woff',
  '.woff2',
  '.xml',
]);

function isDocumentNavigation(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return false;
  }

  const accept = req.headers.accept || '';
  return accept.includes('text/html') || accept.includes('*/*');
}

function isStaticAssetRequest(req) {
  const extension = path.extname(req.path).toLowerCase();
  return staticAssetExtensions.has(extension);
}

/**
 * Sandboxed artifact previews run on an opaque origin, so a link that escapes a preview asks for
 * the app shell as a cross-site frame. `frame-ancestors 'self'` already forbids that embedding —
 * refusing the shell here keeps the escape a quiet 404 instead of a cascade of blocked assets.
 */
function isCrossSiteFrameNavigation(req) {
  const destination = req.headers['sec-fetch-dest'];
  if (destination !== 'iframe' && destination !== 'frame') {
    return false;
  }
  return req.headers['sec-fetch-site'] === 'cross-site';
}

function rejectCrossSiteFrameNavigation(req, res, next) {
  if (!isCrossSiteFrameNavigation(req)) {
    return next();
  }

  return res.status(404).send('Not Found');
}

function createSpaFallback(indexHTML, transformIndexHtml = (html) => html) {
  return (req, res) => {
    if (
      !isDocumentNavigation(req) ||
      isStaticAssetRequest(req) ||
      isCrossSiteFrameNavigation(req)
    ) {
      return res.status(404).send('Not Found');
    }

    res.set({
      'Cache-Control': process.env.INDEX_CACHE_CONTROL || 'no-cache, no-store, must-revalidate',
      Pragma: process.env.INDEX_PRAGMA || 'no-cache',
      Expires: process.env.INDEX_EXPIRES || '0',
    });

    const lang = req.cookies.lang || req.headers['accept-language']?.split(',')[0] || 'en-US';
    const saneLang = lang.replace(/"/g, '&quot;');
    const localizedIndexHtml = indexHTML.replace(/lang="en-US"/g, `lang="${saneLang}"`);
    const updatedIndexHtml = transformIndexHtml(localizedIndexHtml, req, res);

    res.type('html');
    return res.send(updatedIndexHtml);
  };
}

module.exports = {
  createSpaFallback,
  isCrossSiteFrameNavigation,
  isDocumentNavigation,
  isStaticAssetRequest,
  rejectCrossSiteFrameNavigation,
};
