const isFrenchLocale = (req) => {
  const cookieLang = typeof req?.cookies?.lang === 'string' ? req.cookies.lang : '';
  const headerLang =
    typeof req?.headers?.['accept-language'] === 'string' ? req.headers['accept-language'] : '';
  const source = cookieLang || headerLang;
  return source.toLowerCase().startsWith('fr');
};

/**
 * The 404 body for a File the requester may not have. A missing File and a withheld
 * code-execution output answer identically, so the response does not reveal which it is.
 */
const fileNotFoundBody = (req) => ({
  error: 'Not Found',
  code: 'file_not_found',
  message: isFrenchLocale(req) ? 'Fichier introuvable' : 'File not found',
});

module.exports = { isFrenchLocale, fileNotFoundBody };
