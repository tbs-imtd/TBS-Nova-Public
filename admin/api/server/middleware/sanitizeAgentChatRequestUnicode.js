const { sanitizeUserChatUnicode } = require('@librechat/api');

function sanitizeAgentChatRequestUnicode(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    if (typeof req.body.text === 'string') {
      req.body.text = sanitizeUserChatUnicode(req.body.text);
    }
    const edited = req.body.editedContent;
    if (edited && typeof edited === 'object' && typeof edited.text === 'string') {
      edited.text = sanitizeUserChatUnicode(edited.text);
    }
  }
  next();
}

module.exports = sanitizeAgentChatRequestUnicode;
