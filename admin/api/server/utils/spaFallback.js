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

function createSpaFallback(indexHTML) {
  return (req, res) => {
    if (!isDocumentNavigation(req) || isStaticAssetRequest(req)) {
      return res.status(404).send('Not Found');
    }

    res.set({
      'Cache-Control': process.env.INDEX_CACHE_CONTROL || 'no-cache, no-store, must-revalidate',
      Pragma: process.env.INDEX_PRAGMA || 'no-cache',
      Expires: process.env.INDEX_EXPIRES || '0',
    });

    const lang = req.cookies.lang || req.headers['accept-language']?.split(',')[0] || 'en-US';
    const saneLang = lang.replace(/"/g, '&quot;');
    const updatedIndexHtml = indexHTML.replace(/lang="en-US"/g, `lang="${saneLang}"`);

    res.type('html');
    return res.send(updatedIndexHtml);
  };
}

module.exports = {
  createSpaFallback,
  isDocumentNavigation,
  isStaticAssetRequest,
};
