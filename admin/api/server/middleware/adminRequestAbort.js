const attachAdminRequestAbortSignal = (req, res, next) => {
  const controller = new AbortController();
  const abort = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  const cleanup = () => res.removeListener('close', abort);

  req.adminRequestSignal = controller.signal;
  res.once('close', abort);
  res.once('finish', cleanup);
  next();
};

module.exports = attachAdminRequestAbortSignal;
