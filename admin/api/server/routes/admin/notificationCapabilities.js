const axios = require('axios');
const { notificationCapabilitiesSchema } = require('librechat-data-provider');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

module.exports = async (req, res) => {
  const unavailable = (status) =>
    res.status(status).json({
      error_code: 'RELEASE_UNAVAILABLE',
      message: 'Release media tools are unavailable.',
      messageFr: 'Les outils de médias des versions sont indisponibles.',
    });
  try {
    const response = await axios.get(`${getNovaApiBaseUrl()}/api/notifications/capabilities`, {
      headers: buildNovaProxyHeaders(req),
      timeout: 5000,
      maxRedirects: 0,
      maxContentLength: 2048,
      validateStatus: () => true,
    });
    if (response.status < 200 || response.status >= 300) {
      return unavailable(response.status);
    }
    const parsed = notificationCapabilitiesSchema.safeParse(response.data);
    return parsed.success ? res.json(parsed.data) : unavailable(502);
  } catch {
    return unavailable(502);
  }
};
