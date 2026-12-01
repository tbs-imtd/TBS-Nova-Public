import { randomUUID } from 'node:crypto';

import type { NotificationReleaseState } from '@librechat/data-schemas';
import type { TNotification } from 'librechat-data-provider';
import type { Model } from 'mongoose';

export const RELEASE_CLAIM_MS = 3 * 60 * 1000;

export function releasePublicationKey(notification: TNotification): string {
  return `${notification.publishedAt ?? ''}_${notification.id}`;
}

export function createAutomaticReleaseService(deps: {
  states: Model<NotificationReleaseState>;
  latest: (userId: string) => Promise<TNotification | null>;
  visible: (userId: string, notificationId: string) => Promise<TNotification | null>;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  let indexPromise: Promise<void> | undefined;
  async function ensureState(userId: string) {
    // Production disables Mongoose autoIndex; schema declarations alone cannot enforce claims.
    indexPromise ??= deps.states
      .createIndexes()
      .then(() => undefined)
      .catch((error) => {
        indexPromise = undefined;
        throw error;
      });
    await indexPromise;
    try {
      await deps.states.updateOne({ userId }, { $setOnInsert: { userId } }, { upsert: true });
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 11000) {
        throw error;
      }
    }
  }

  async function candidate(userId: string) {
    const notification = await deps.latest(userId);
    if (!notification) {
      return null;
    }
    const state = await deps.states.findOne({ userId }).lean();
    return (state?.acknowledgedKey ?? '') < releasePublicationKey(notification)
      ? notification
      : null;
  }

  async function claim(userId: string, notificationId: string) {
    const notification = await deps.visible(userId, notificationId);
    if (!notification?.autoShow || notification.type !== 'release_note') {
      return null;
    }
    await ensureState(userId);
    const leaseToken = randomUUID();
    const time = now();
    const state = await deps.states
      .findOneAndUpdate(
        {
          userId,
          acknowledgedKey: { $lt: releasePublicationKey(notification) },
          $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $lte: time } }],
        },
        {
          $set: {
            leaseToken,
            leaseNotificationId: notificationId,
            leaseExpiresAt: new Date(time.getTime() + RELEASE_CLAIM_MS),
          },
        },
        { new: true },
      )
      .lean();
    return state ? { notification, leaseToken } : null;
  }

  async function renew(userId: string, leaseToken: string) {
    const state = await deps.states.findOne({ userId, leaseToken }).lean();
    if (!state?.leaseNotificationId) {
      return false;
    }
    const notification = await deps.visible(userId, state.leaseNotificationId);
    if (
      !notification?.autoShow ||
      (state.acknowledgedKey ?? '') >= releasePublicationKey(notification)
    ) {
      return false;
    }
    const time = now();
    const result = await deps.states.updateOne(
      { userId, leaseToken, leaseExpiresAt: { $gt: time } },
      {
        $set: { leaseExpiresAt: new Date(time.getTime() + RELEASE_CLAIM_MS) },
      },
    );
    return result.matchedCount === 1;
  }

  async function release(userId: string, leaseToken: string) {
    await deps.states.updateOne(
      { userId, leaseToken },
      {
        $unset: { leaseToken: 1, leaseNotificationId: 1, leaseExpiresAt: 1 },
      },
    );
  }

  async function acknowledge(userId: string, notificationId: string) {
    const notification = await deps.visible(userId, notificationId);
    if (!notification || notification.type !== 'release_note') {
      return false;
    }
    await ensureState(userId);
    await deps.states.updateOne(
      { userId },
      {
        $max: { acknowledgedKey: releasePublicationKey(notification) },
      },
    );
    await deps.states.updateOne(
      { userId, leaseNotificationId: notificationId },
      {
        $unset: { leaseToken: 1, leaseNotificationId: 1, leaseExpiresAt: 1 },
      },
    );
    return true;
  }

  return { candidate, claim, renew, release, acknowledge };
}
