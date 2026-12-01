const path = require('path');
const NOVA_LOGO_FILENAME = 'nova-star-white.png';
const NOVA_LOGO_PATH = path.join(__dirname, 'emails/assets', NOVA_LOGO_FILENAME);

const getPublicAppUrl = (value = process.env.DOMAIN_CLIENT) => {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return '';
  }

  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return '';
    }

    const normalized = `${url.origin}${url.pathname}`.replace(/\/$/, '');
    return normalized || url.origin;
  } catch {
    return '';
  }
};

const buildNovaLogoAttachment = () => ({
  filename: NOVA_LOGO_FILENAME,
  path: NOVA_LOGO_PATH,
  cid: NOVA_LOGO_FILENAME,
  contentType: 'image/png',
});

module.exports = { getPublicAppUrl, buildNovaLogoAttachment, NOVA_LOGO_PATH };
