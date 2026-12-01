jest.mock('~/models/Notification', () => ({
  createNotifications: jest.fn().mockResolvedValue([]),
}));

jest.mock('~/server/utils/sendEmail', () => jest.fn().mockResolvedValue({ id: 'email' }));

const NotificationModel = require('~/models/Notification');
const sendEmail = require('~/server/utils/sendEmail');
const {
  USAGE_RESET_EMAIL_SUBJECT,
  getGreetingName,
  getPublicAppUrl,
  notifyUserOfUsageReset,
} = require('~/server/services/UsageResetNotifyService');

describe('UsageResetNotifyService', () => {
  const originalEmailFrom = process.env.EMAIL_FROM;
  const originalDomainClient = process.env.DOMAIN_CLIENT;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.EMAIL_FROM = 'support@example.com';
    process.env.DOMAIN_CLIENT = 'https://nova.example.com/';
  });

  afterAll(() => {
    if (originalEmailFrom === undefined) {
      delete process.env.EMAIL_FROM;
    } else {
      process.env.EMAIL_FROM = originalEmailFrom;
    }

    if (originalDomainClient === undefined) {
      delete process.env.DOMAIN_CLIENT;
    } else {
      process.env.DOMAIN_CLIENT = originalDomainClient;
    }
  });

  it('uses the first name for greetings and ignores email-like names', () => {
    expect(getGreetingName('Test User')).toBe('Test');
    expect(getGreetingName('Alex')).toBe('Alex');
    expect(getGreetingName('user@example.com')).toBe('');
    expect(getGreetingName('')).toBe('');
    expect(getGreetingName(undefined)).toBe('');
  });

  it('normalizes the public app URL', () => {
    expect(getPublicAppUrl('https://nova.example.com/')).toBe('https://nova.example.com');
    expect(getPublicAppUrl('https://nova.example.com/app/')).toBe('https://nova.example.com/app');
    expect(getPublicAppUrl('not-a-url')).toBe('');
    expect(getPublicAppUrl('')).toBe('');
  });

  it('creates bilingual notification and sends a bilingual email', async () => {
    const user = {
      _id: 'user-1',
      email: 'user@example.com',
      name: 'Test User',
      preferredLanguage: 'en',
    };
    const actor = { _id: 'admin-1', email: 'admin@example.com', name: 'Admin' };

    await notifyUserOfUsageReset({ user, actor, previousUsage: 1_000_000 });

    expect(NotificationModel.createNotifications).toHaveBeenCalledTimes(1);
    const [payloads] = NotificationModel.createNotifications.mock.calls[0];
    expect(payloads[0].titleEn).toContain('reset');
    expect(payloads[0].titleFr).toContain('réinitialisée');
    expect(payloads[0].bodyEn).not.toContain('most active users');
    expect(payloads[0].delivery).toBe('recipient');
    expect(payloads[0].recipientUserId).toBe(user._id);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].template).toBe('usageReset.handlebars');
    expect(sendEmail.mock.calls[0][0].subject).toBe(USAGE_RESET_EMAIL_SUBJECT);
    expect(sendEmail.mock.calls[0][0].subject).toContain('Your TBS Nova');
    expect(sendEmail.mock.calls[0][0].subject).toContain('crédits SCT Nova');
    expect(sendEmail.mock.calls[0][0].payload).toEqual({
      name: 'Test User',
      greetingName: 'Test',
      supportEmail: 'support@example.com',
      appUrl: 'https://nova.example.com',
    });
    expect(sendEmail.mock.calls[0][0].attachments).toEqual([
      expect.objectContaining({
        filename: 'nova-star-white.png',
        cid: 'nova-star-white.png',
        contentType: 'image/png',
      }),
    ]);
  });

  it('sends the same bilingual email regardless of preferred language', async () => {
    const user = {
      _id: 'user-2',
      email: 'user.fr@example.com',
      name: 'Utilisateur',
      preferredLanguage: 'fr',
    };

    await notifyUserOfUsageReset({
      user,
      actor: { _id: 'admin-1' },
      previousUsage: 500,
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].template).toBe('usageReset.handlebars');
    expect(sendEmail.mock.calls[0][0].subject).toBe(USAGE_RESET_EMAIL_SUBJECT);
    expect(sendEmail.mock.calls[0][0].payload.greetingName).toBe('Utilisateur');
  });

  it('skips email when the user has no address', async () => {
    await notifyUserOfUsageReset({
      user: { _id: 'user-3', name: 'No Email' },
      actor: { _id: 'admin-1' },
    });

    expect(NotificationModel.createNotifications).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
