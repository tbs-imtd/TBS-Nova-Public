const cookie = require('cookie');

const RETURN_COOKIE = 'command_center_oauth_return';
const COOKIE_PATH = '/oauth';

function isSecureCookie() {
  return process.env.DOMAIN_CLIENT?.startsWith('https://') === true;
}

function markCommandCenterReturn(res) {
  res.cookie(RETURN_COOKIE, '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(),
    maxAge: 10 * 60 * 1000,
    path: COOKIE_PATH,
  });
}

function consumeCommandCenterReturn(req, res) {
  const parsed = cookie.parse(req.headers?.cookie || '');
  if (parsed[RETURN_COOKIE] !== '1') return false;
  res.clearCookie(RETURN_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(),
    path: COOKIE_PATH,
  });
  return true;
}

module.exports = { markCommandCenterReturn, consumeCommandCenterReturn };
