const { getUserEntraGroups } = require('~/server/services/GraphApiService');

const parseEntraAdminGroupIds = () =>
  (process.env.ENTRA_ADMIN_GROUP_IDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

const getEntraAdminGroupIds = () => parseEntraAdminGroupIds();

const isEntraAdmin = async ({ accessToken, openidId, adminGroupIds } = {}) => {
  const groupIds = adminGroupIds ?? getEntraAdminGroupIds();
  if (!accessToken || !openidId || groupIds.length === 0) {
    return false;
  }

  const userGroupIds = await getUserEntraGroups(accessToken, openidId);
  if (!Array.isArray(userGroupIds) || userGroupIds.length === 0) {
    return false;
  }

  return userGroupIds.some((groupId) => groupIds.includes(groupId));
};

module.exports = {
  getEntraAdminGroupIds,
  isEntraAdmin,
};
