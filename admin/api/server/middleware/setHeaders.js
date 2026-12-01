const { isCorsOriginAllowed, normalizeOrigin } = require('~/server/utils/corsOptions');

function setHeaders(req, res, next) {
  const origin = req.headers.origin;
  const corsOrigin = isCorsOriginAllowed(origin) ? normalizeOrigin(origin) : undefined;
  const headers = {
    Connection: 'keep-alive',
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  };
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers.Vary = 'Origin';
  }
  res.writeHead(200, {
    ...headers,
  });
  next();
}

module.exports = setHeaders;
