import { z } from 'zod';
import {
  logger,
  getTenantId,
  runAsSystem,
  tenantStorage,
  SYSTEM_TENANT_ID,
} from '@librechat/data-schemas';
import {
  adminEmailContentSchema,
  adminUsageEmailSettingsSchema,
  renderAdminUsageEmailContent,
  usageLimitAdjustmentConfigUpdateSchema,
  DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
} from 'librechat-data-provider';
import type {
  IAdminUsageEmailSettings,
  IAdminUsageEmailDelivery,
  IMonthlyUsage,
  IUser,
} from '@librechat/data-schemas';
import type {
  AdminUsageEmailSettings,
  AdminUsageEmailResponse,
  FinOpsPolicySettings,
} from 'librechat-data-provider';
import type { Model, Types } from 'mongoose';
import type { AdminEmailSender } from './types';
import { toAdminEmailDisplayName, toAdminEmailFailureCode } from './runner';

const SETTINGS_KEY = 'usage-warning';
const BATCH_SIZE = 100;
const EMAIL_SCHEMA = z.string().email();

export interface AdminUsageEmailModels {
  AdminUsageEmailSettings: Model<IAdminUsageEmailSettings>;
  AdminUsageEmailDelivery: Model<IAdminUsageEmailDelivery>;
}

function tenantId(): string | null {
  const tenant = getTenantId();
  return tenant && tenant !== SYSTEM_TENANT_ID ? tenant : null;
}

export async function getAdminUsageEmailSettings({
  AdminUsageEmailSettings,
  AdminUsageEmailDelivery,
}: AdminUsageEmailModels): Promise<AdminUsageEmailResponse> {
  const month = new Date().toISOString().slice(0, 7);
  const [stored, rows] = await Promise.all([
    AdminUsageEmailSettings.findOne({ key: SETTINGS_KEY, tenantId: tenantId() }).lean(),
    AdminUsageEmailDelivery.aggregate<{
      _id: IAdminUsageEmailDelivery['status'];
      count: number;
      lastSentAt: Date | null;
    }>([
      { $match: { tenantId: tenantId(), month } },
      { $group: { _id: '$status', count: { $sum: 1 }, lastSentAt: { $max: '$sentAt' } } },
    ]),
  ]);
  const settings = stored
    ? adminUsageEmailSettingsSchema.parse({
        enabled: stored.enabled,
        autoResetEnabled: stored.autoResetEnabled,
        thresholdPercent: stored.thresholdPercent,
        content: stored.content,
      })
    : DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS;
  const activity: AdminUsageEmailResponse['activity'] = {
    month,
    sent: 0,
    failed: 0,
    unconfirmed: 0,
    suppressed: 0,
    lastSentAt: null,
  };
  for (const row of rows) {
    if (row._id === 'sending') activity.unconfirmed = row.count;
    else activity[row._id] = row.count;
    if (row._id === 'sent') activity.lastSentAt = row.lastSentAt?.toISOString() ?? null;
  }
  return { settings, activity };
}

export async function saveAdminUsageEmailSettings(
  models: AdminUsageEmailModels,
  settings: AdminUsageEmailSettings,
  updatedBy: Types.ObjectId | string,
): Promise<AdminUsageEmailResponse> {
  const validated = adminUsageEmailSettingsSchema.parse(settings);
  await models.AdminUsageEmailSettings.findOneAndUpdate(
    { key: SETTINGS_KEY, tenantId: tenantId() },
    { $set: { ...validated, updatedBy } },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  return getAdminUsageEmailSettings(models);
}

export interface AdminUsageEmailRunnerDeps extends AdminUsageEmailModels {
  User: Model<IUser>;
  MonthlyUsage: Model<IMonthlyUsage>;
  /** Same instance-wide published policy used by Nova; invalid policy data must throw. */
  loadPublishedPolicy: () => Promise<FinOpsPolicySettings | null>;
  /** Nova's instance-wide self-service monthly reset limit; read failures must throw. */
  loadResetLimit: () => Promise<number>;
  creditsPerCAD: number;
  legacyQuota: (accountType: string) => number;
  isEmailConfigured: () => boolean;
  createSender: () => AdminEmailSender;
  renderDocument: (
    content: { subject: string; body: string },
    options?: { unsubscribeUrl?: string | null },
  ) => Promise<string>;
  createUnsubscribeUrl: (userId: Types.ObjectId, tenantId: string | null) => Promise<string | null>;
  onDelivery?: (
    delivery: IAdminUsageEmailDelivery,
    actorId: Types.ObjectId,
  ) => void | Promise<void>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

/** Unique durable claims prevent repeat sends across polls, restarts and concurrent instances.
 * Ambiguous or failed attempts are never automatically retried: SMTP has no idempotency key. */
export function createAdminUsageEmailRunner(deps: AdminUsageEmailRunnerDeps) {
  const now = deps.now ?? (() => new Date());
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let pending: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;

  const processSettings = async (configuration: IAdminUsageEmailSettings) => {
    const settings = adminUsageEmailSettingsSchema.parse({
      enabled: configuration.enabled,
      autoResetEnabled: configuration.autoResetEnabled,
      thresholdPercent: configuration.thresholdPercent,
      content: configuration.content,
    });
    if (!settings.autoResetEnabled && !deps.isEmailConfigured()) return;
    const policy = await deps.loadPublishedPolicy();
    const overrides = new Map(
      policy?.userOverrides.map((entry) => [entry.userId, entry.monthlyBudgetCAD]),
    );
    const month = now().toISOString().slice(0, 7);
    let after: Types.ObjectId | undefined;
    let sender: AdminEmailSender | undefined;
    try {
      while (!stopped) {
        // Match Nova's legacy Plus default, including null and absent account types.
        const users = await deps.User.find({
          tenantId: configuration.tenantId,
          accountType: { $in: ['Plus', null] },
          ...(after ? { _id: { $gt: after } } : {}),
        })
          .select('_id name username email accountType usageEmailsEnabled')
          .sort({ _id: 1 })
          .limit(BATCH_SIZE)
          .lean<
            Pick<
              IUser,
              '_id' | 'name' | 'username' | 'email' | 'accountType' | 'usageEmailsEnabled'
            >[]
          >();
        if (!users.length) return;
        after = users[users.length - 1]._id;
        const userIds = users.map((user) => user._id);
        const [usageRows, attempts] = await Promise.all([
          deps.MonthlyUsage.find({ user: { $in: userIds }, month, usage: { $gt: 0 } }).lean(),
          deps.AdminUsageEmailDelivery.find({
            tenantId: configuration.tenantId,
            user: { $in: userIds },
            month,
          })
            .select('user periodKey')
            .lean(),
        ]);
        const usageByUser = new Map(usageRows.map((row) => [row.user.toString(), row]));
        const attempted = new Set(attempts.map((row) => `${row.user}:${row.periodKey}`));
        for (const user of users) {
          if (stopped || now().toISOString().slice(0, 7) !== month) return;
          const usage = usageByUser.get(user._id.toString());
          if (!usage) continue;
          const wantsEmail =
            user.usageEmailsEnabled !== false &&
            EMAIL_SCHEMA.safeParse(user.email).success &&
            deps.isEmailConfigured();
          if (!wantsEmail && !settings.autoResetEnabled) continue;
          const resetCount = usage.selfServiceResetCount ?? 0;
          if (!Number.isInteger(resetCount) || resetCount < 0) continue;
          const periodKey = usage.lastResetDate?.toISOString() ?? month;
          if (attempted.has(`${user._id}:${periodKey}`)) continue;
          const budgetCAD =
            overrides.get(user._id.toString()) ?? policy?.tiers.plus.monthlyBudgetCAD;
          let quota: number | null =
            usage.customQuota ?? deps.legacyQuota(user.accountType ?? 'Plus');
          if (policy) {
            quota = budgetCAD == null ? null : Math.round(budgetCAD * deps.creditsPerCAD);
          }
          if (quota == null || !Number.isFinite(quota) || quota <= 0) continue;
          const percent = (usage.usage / quota) * 100;
          if (!Number.isFinite(percent) || percent < settings.thresholdPercent) continue;
          const { maxUsageResetsPerMonth } = usageLimitAdjustmentConfigUpdateSchema.parse({
            maxUsageResetsPerMonth: await deps.loadResetLimit(),
          });
          if (resetCount >= maxUsageResetsPerMonth) continue;
          const content = adminEmailContentSchema.parse(
            renderAdminUsageEmailContent(settings, percent, month),
          );
          const unsubscribeUrl = wantsEmail
            ? await deps.createUnsubscribeUrl(user._id, configuration.tenantId)
            : null;
          const html = unsubscribeUrl
            ? await deps.renderDocument(content, { unsubscribeUrl })
            : null;
          if (!html && !settings.autoResetEnabled) continue;
          // Recheck after async rendering: disabling or editing settings stops this old snapshot.
          const current = await deps.AdminUsageEmailSettings.exists({
            _id: configuration._id,
            enabled: true,
            updatedAt: configuration.updatedAt,
          });
          if (!current || stopped || now().toISOString().slice(0, 7) !== month) return;
          const stillPlus = await deps.User.exists({
            _id: user._id,
            tenantId: configuration.tenantId,
            accountType: { $in: ['Plus', null] },
          });
          if (!stillPlus) continue;
          const { maxUsageResetsPerMonth: currentLimit } =
            usageLimitAdjustmentConfigUpdateSchema.parse({
              maxUsageResetsPerMonth: await deps.loadResetLimit(),
            });
          if (resetCount >= currentLimit) continue;
          // Match the counter as well as the period: Nova reserves a reset by incrementing
          // this same counter before resetting usage. A concurrent reservation must win.
          const eligibleUsage = {
            _id: usage._id,
            user: user._id,
            month,
            lastResetDate: usage.lastResetDate ?? null,
            usage: { $gte: (quota * settings.thresholdPercent) / 100 },
            $or: [
              { selfServiceResetCount: resetCount },
              ...(resetCount === 0 ? [{ selfServiceResetCount: { $exists: false } }] : []),
            ],
          };
          if (stopped) return;
          let delivery;
          try {
            delivery = await deps.AdminUsageEmailDelivery.create({
              tenantId: configuration.tenantId,
              user: user._id,
              month,
              periodKey,
              status: 'sending',
            });
          } catch (error) {
            if ((error as { code?: number }).code === 11000) continue;
            throw error;
          }
          if (stopped || now().toISOString().slice(0, 7) !== month) {
            await deps.AdminUsageEmailDelivery.deleteOne({ _id: delivery._id });
            return;
          }
          const resetAt = new Date(
            Math.max(now().getTime(), (usage.lastResetDate?.getTime() ?? 0) + 1),
          );
          // Reset usage and consume a self-service allowance in one conditional write.
          // Do this before SMTP so a lost race can never send a reset notification.
          // An uncertain database write keeps the claim and must not be retried.
          const eligible = settings.autoResetEnabled
            ? await deps.MonthlyUsage.findOneAndUpdate(
                eligibleUsage,
                {
                  $set: { usage: 0, lastResetDate: resetAt },
                  $inc: { selfServiceResetCount: 1 },
                },
                { new: true },
              ).lean()
            : await deps.MonthlyUsage.exists(eligibleUsage);
          if (!eligible) {
            await deps.AdminUsageEmailDelivery.deleteOne({ _id: delivery._id });
            continue;
          }
          if (settings.autoResetEnabled) {
            delivery.resetAt = resetAt;
            await delivery.save();
          }
          const canSend =
            html &&
            unsubscribeUrl &&
            deps.isEmailConfigured() &&
            (await deps.User.exists({
              _id: user._id,
              tenantId: configuration.tenantId,
              accountType: { $in: ['Plus', null] },
              email: user.email,
              usageEmailsEnabled: { $ne: false },
            }));
          try {
            if (!canSend || !html) {
              delivery.status = 'suppressed';
            } else {
              sender ??= deps.createSender();
              await sender.send({
                to: { name: toAdminEmailDisplayName(user), address: user.email },
                ...content,
                text: `${content.body}\n\nStop usage emails / Désactiver les courriels d’utilisation : ${unsubscribeUrl}`,
                html,
              });
              delivery.status = 'sent';
              delivery.sentAt = now();
            }
          } catch (error) {
            delivery.status = 'failed';
            delivery.errorCode = toAdminEmailFailureCode(error);
          }
          await delivery.save();
          try {
            await deps.onDelivery?.(delivery, configuration.updatedBy);
          } catch {
            logger.error('[AdminUsageEmail] Delivery audit failed');
          }
          await sleep(200);
        }
      }
    } finally {
      await sender?.close();
    }
  };

  const drain = async () => {
    if (stopped) return;
    await runAsSystem(async () => {
      const cursor = deps.AdminUsageEmailSettings.find({
        key: SETTINGS_KEY,
        enabled: true,
      })
        .lean()
        .cursor();
      try {
        for await (const configuration of cursor) {
          if (stopped) return;
          const run = async () => processSettings(configuration);
          if (configuration.tenantId) {
            await tenantStorage.run({ tenantId: configuration.tenantId }, run);
          } else {
            await run();
          }
        }
      } finally {
        await cursor.close();
      }
    });
  };
  const runOnce = () => {
    pending ??= drain().finally(() => {
      pending = null;
    });
    return pending;
  };
  const kick = () => {
    void runOnce().catch(() => {
      logger.error('[AdminUsageEmail] Notification scan failed');
    });
  };
  return {
    runOnce,
    start() {
      if (timer) return;
      stopped = false;
      kick();
      timer = setInterval(() => {
        kick();
      }, 60_000);
      timer.unref();
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      timer = undefined;
      if (pending) {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          pending.catch(() => undefined),
          new Promise<void>((resolve) => {
            timeout = setTimeout(resolve, 8_000);
          }),
        ]);
        clearTimeout(timeout);
      }
    },
  };
}
