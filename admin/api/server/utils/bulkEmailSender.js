const nodemailer = require('nodemailer');
const { z } = require('zod');
const { checkEmailConfig } = require('@librechat/api');
const { adminEmailContentSchema } = require('librechat-data-provider');
const { buildNovaLogoAttachment } = require('./emailAssets');
const {
  buildSmtpTransportOptions,
  getEmailFromAddress,
  sendEmailViaMailgun,
} = require('./sendEmail');

const addressSchema = z.string().email();
const isEmailConfigured = () =>
  addressSchema.safeParse(process.env.EMAIL_FROM).success && checkEmailConfig();

/** One SMTP pool per job; every envelope has exactly one validated mailbox. */
const createBulkEmailSender = ({ maxConnections = 2 } = {}) => {
  const mailgun = Boolean(process.env.MAILGUN_API_KEY && process.env.MAILGUN_DOMAIN);
  const transporter = mailgun
    ? null
    : nodemailer.createTransport({
        ...buildSmtpTransportOptions(),
        pool: true,
        maxConnections,
        connectionTimeout: 30_000,
        greetingTimeout: 30_000,
        socketTimeout: 30_000,
      });
  return {
    async send({ to, subject, html, text }) {
      if (
        !addressSchema.safeParse(to.address).success ||
        !adminEmailContentSchema.safeParse({ subject, body: text }).success
      ) {
        const error = new Error('INVALID_MESSAGE');
        error.code = 'INVALID_MESSAGE';
        throw error;
      }
      const options = {
        from: getEmailFromAddress(),
        to,
        subject,
        html,
        text,
        envelope: { from: process.env.EMAIL_FROM, to: to.address },
        attachments: [buildNovaLogoAttachment()],
        headers: {
          'Auto-Submitted': 'auto-generated',
          'X-Auto-Response-Suppress': 'OOF, AutoReply',
        },
      };
      if (mailgun) {
        await sendEmailViaMailgun({ ...options, to: to.address, safeErrors: true });
        return;
      }
      const result = await transporter.sendMail(options);
      if (result.rejected?.length) {
        const error = new Error('SEND_FAILED');
        error.code = 'SEND_FAILED';
        throw error;
      }
    },
    close() {
      transporter?.close();
    },
  };
};
module.exports = { createBulkEmailSender, isEmailConfigured };
