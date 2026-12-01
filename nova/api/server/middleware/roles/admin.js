const { SystemRoles, normalizeSystemRole } = require('librechat-data-provider');
const { getEntraAdminGroupIds, isEntraAdmin } = require('~/server/services/EntraAdminService');

async function checkAdmin(req, res, next) {
  try {
    if (normalizeSystemRole(req.user?.role) === SystemRoles.ADMIN) {
      return next();
    }

    const adminGroupIds = getEntraAdminGroupIds();
    if (adminGroupIds.length === 0) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    if (req.user?.provider !== 'openid') {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const accessToken = req.user?.federatedTokens?.access_token;
    const openidId = req.user?.openidId;
    const isAdmin = await isEntraAdmin({ accessToken, openidId, adminGroupIds });

    if (!isAdmin) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    return next();
  } catch (_error) {
    res.status(500).json({ message: 'Internal Server Error' });
  }
}

module.exports = checkAdmin;
