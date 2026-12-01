const { resolveBuildInfo } = require('@librechat/api');
const { version } = require('../../package.json');

const RELEASE_ID_PLACEHOLDER = '__NOVA_RELEASE_ID__';

function getReleaseInfo() {
  const buildInfo = resolveBuildInfo();
  return {
    id: buildInfo.commit || version,
    version,
    commit: buildInfo.commit,
    buildDate: buildInfo.buildDate,
  };
}

function injectReleaseId(indexHTML) {
  return indexHTML.replace(RELEASE_ID_PLACEHOLDER, getReleaseInfo().id);
}

module.exports = {
  getReleaseInfo,
  injectReleaseId,
};
