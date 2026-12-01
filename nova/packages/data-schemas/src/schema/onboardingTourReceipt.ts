import { Schema } from 'mongoose';
import { ONBOARDING_TOUR_OUTCOMES } from 'librechat-data-provider';
import type { IOnboardingTourReceipt } from '~/types';

const rolloutIdentifierField = {
  type: String,
  required: true,
  trim: true,
  minlength: 1,
  maxlength: 64,
  match: /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/,
  immutable: true,
} as const;

const onboardingTourReceiptSchema = new Schema<IOnboardingTourReceipt>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    tenantId: {
      type: String,
      index: true,
      immutable: true,
    },
    tourId: rolloutIdentifierField,
    tourVersion: rolloutIdentifierField,
    outcome: {
      type: String,
      enum: ONBOARDING_TOUR_OUTCOMES,
      required: true,
      immutable: true,
    },
    acknowledgedAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
    completedAt: {
      type: Date,
    },
  },
  {
    versionKey: false,
  },
);

onboardingTourReceiptSchema.index(
  { tenantId: 1, userId: 1, tourId: 1, tourVersion: 1 },
  { unique: true },
);

export default onboardingTourReceiptSchema;
