import { createHash, randomBytes } from 'crypto';
import { runAsSystem } from '@librechat/data-schemas';
import { usageEmailUnsubscribeSchema } from 'librechat-data-provider';
import type { IUsageEmailUnsubscribe, IUser } from '@librechat/data-schemas';
import type { Model, Types } from 'mongoose';

export interface UsageEmailPreferenceModels {
  User: Model<IUser>;
  UsageEmailUnsubscribe: Model<IUsageEmailUnsubscribe>;
}

export interface UsageEmailIdentity {
  userId: Types.ObjectId | string;
  tenantId: string | null;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function getUsageEmailPreference(User: Model<IUser>, identity: UsageEmailIdentity) {
  const user = await User.findOne({ _id: identity.userId, tenantId: identity.tenantId })
    .select('usageEmailsEnabled')
    .lean();
  return user ? { enabled: user.usageEmailsEnabled !== false } : null;
}

export async function setUsageEmailPreference(
  User: Model<IUser>,
  identity: UsageEmailIdentity,
  enabled: boolean,
) {
  const user = await User.findOneAndUpdate(
    { _id: identity.userId, tenantId: identity.tenantId },
    {
      $set: {
        usageEmailsEnabled: enabled,
        // Re-enabling revokes every old email link, including links issued concurrently.
        ...(enabled ? { usageEmailPreferenceVersion: randomBytes(16).toString('hex') } : {}),
      },
    },
    { new: true, runValidators: true },
  )
    .select('usageEmailsEnabled')
    .lean();
  return user ? { enabled: user.usageEmailsEnabled !== false } : null;
}

/** The bearer token can only opt out of usage email. Store its hash, never the link. */
export async function issueUsageEmailUnsubscribe(
  models: UsageEmailPreferenceModels,
  identity: UsageEmailIdentity,
  appUrl: string,
): Promise<string | null> {
  const base = new URL(appUrl);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('Invalid public app URL');
  }
  const user = await models.User.findOne({
    _id: identity.userId,
    tenantId: identity.tenantId,
    usageEmailsEnabled: { $ne: false },
  })
    .select('_id usageEmailPreferenceVersion')
    .lean();
  if (!user) return null;
  const token = randomBytes(32).toString('hex');
  await models.UsageEmailUnsubscribe.create({
    user: user._id,
    tenantId: identity.tenantId,
    tokenHash: hashToken(token),
    preferenceVersion: user.usageEmailPreferenceVersion ?? null,
    expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
  });
  base.pathname = `${base.pathname.replace(/\/$/, '')}/usage-email/unsubscribe`;
  base.search = '';
  base.hash = token;
  return base.toString();
}

/** Public capability endpoint: identity and tenant come exclusively from the stored token. */
export async function unsubscribeUsageEmails(
  models: UsageEmailPreferenceModels,
  token: string,
): Promise<boolean> {
  if (!usageEmailUnsubscribeSchema.safeParse({ token }).success) return false;
  return runAsSystem(async () => {
    const grant = await models.UsageEmailUnsubscribe.findOne({
      tokenHash: hashToken(token),
      expiresAt: { $gt: new Date() },
    }).lean();
    if (!grant) return false;
    const result = await models.User.updateOne(
      {
        _id: grant.user,
        tenantId: grant.tenantId,
        usageEmailPreferenceVersion: grant.preferenceVersion,
      },
      { $set: { usageEmailsEnabled: false } },
    );
    return result.matchedCount === 1;
  });
}
