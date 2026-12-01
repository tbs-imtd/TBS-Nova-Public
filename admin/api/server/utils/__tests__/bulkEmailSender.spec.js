const nodemailer = require('nodemailer');
const axios = require('axios');
const { createBulkEmailSender, isEmailConfigured } = require('../bulkEmailSender');
const savedEnv = { ...process.env };
afterEach(() => {
  process.env = { ...savedEnv };
  jest.restoreAllMocks();
});
beforeEach(() => {
  process.env.EMAIL_HOST = 'smtp.example.com';
  process.env.EMAIL_FROM = 'admin@example.com';
  process.env.EMAIL_ENCRYPTION = 'starttls';
  delete process.env.MAILGUN_API_KEY;
  delete process.env.MAILGUN_DOMAIN;
});
const message = {
  to: { name: 'User', address: 'user@example.com' },
  subject: 'Notice',
  text: 'Hello',
  html: '<p>Hello</p>',
};
it('reuses a pool with required STARTTLS, individual envelopes, and closes it', async () => {
  const sendMail = jest.fn(async () => ({ accepted: ['user@example.com'], rejected: [] }));
  const close = jest.fn();
  const transport = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail, close });
  const sender = createBulkEmailSender({ maxConnections: 2 });
  await sender.send(message);
  await sender.send(message);
  sender.close();
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledWith(
    expect.objectContaining({ pool: true, maxConnections: 2, requireTLS: true, secure: false }),
  );
  expect(sendMail).toHaveBeenCalledWith(
    expect.objectContaining({
      to: message.to,
      envelope: { from: 'admin@example.com', to: 'user@example.com' },
      text: 'Hello',
      headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'OOF, AutoReply' },
      attachments: [expect.objectContaining({ cid: 'nova-star-white.png' })],
    }),
  );
  expect(close).toHaveBeenCalledTimes(1);
});
it('rejects address lists and header injection before sending', async () => {
  const sendMail = jest.fn();
  jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail, close: jest.fn() });
  const sender = createBulkEmailSender();
  await expect(
    sender.send({ ...message, to: { name: 'User', address: 'one@example.com, two@example.com' } }),
  ).rejects.toMatchObject({ code: 'INVALID_MESSAGE' });
  await expect(
    sender.send({ ...message, subject: 'Notice\r\nBcc: other@example.com' }),
  ).rejects.toMatchObject({ code: 'INVALID_MESSAGE' });
  expect(sendMail).not.toHaveBeenCalled();
  sender.close();
});
it('supports unauthenticated SMTP and requires a sender address', () => {
  expect(isEmailConfigured()).toBe(true);
  delete process.env.EMAIL_FROM;
  expect(isEmailConfigured()).toBe(false);
});
it('sends Mailgun to one address with text and suppresses raw error details', async () => {
  process.env.MAILGUN_API_KEY = 'fixture-key';
  process.env.MAILGUN_DOMAIN = 'example.com';
  const post = jest.spyOn(axios, 'post').mockResolvedValue({ data: { id: 'test' } });
  const sender = createBulkEmailSender();
  await sender.send(message);
  const fields = post.mock.calls[0][1]._streams
    .filter((entry) => typeof entry === 'string')
    .join('');
  expect(fields).toContain('name="text"');
  expect(fields).toContain('name="h:Auto-Submitted"');
  expect(fields).toContain('user@example.com');
  post.mockRejectedValueOnce(new Error('private credentials'));
  await expect(sender.send(message)).rejects.toThrow('SEND_FAILED');
  sender.close();
});
