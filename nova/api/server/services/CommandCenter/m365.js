const axios = require('axios');
const { createCommandCenterClassificationContextToken } = require('@librechat/api');
const { acquireDelegatedAssertion } = require('./credential');

async function requestM365(user, localDate, path, body = {}) {
  const delegated = await acquireDelegatedAssertion(user.tenantId, user._id);
  const { token } = createCommandCenterClassificationContextToken({ user, localDate });
  const response = await axios.post(`${process.env.COMMAND_CENTER_M365_URL}${path}`, body, {
    headers: {
      Authorization: `Bearer ${delegated.accessToken}`,
      'X-Nova-Classification-Context': token,
    },
    timeout: 30000,
  });
  if (response.data?.classification !== 'protected_b') {
    const error = new Error('M365 context classification mismatch');
    error.code = 'M365_CLASSIFICATION_MISMATCH';
    throw error;
  }
  return response.data;
}

module.exports = { requestM365 };
