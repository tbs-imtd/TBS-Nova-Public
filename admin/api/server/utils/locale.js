const isFrenchLocale = (req) => {
  const cookieLang = typeof req?.cookies?.lang === 'string' ? req.cookies.lang : '';
  const headerLang =
    typeof req?.headers?.['accept-language'] === 'string' ? req.headers['accept-language'] : '';
  const source = cookieLang || headerLang;
  return source.toLowerCase().startsWith('fr');
};

module.exports = { isFrenchLocale };
