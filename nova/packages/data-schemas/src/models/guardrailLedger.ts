import type { Model } from 'mongoose';
import type {
  IGuardrailScanWindow,
  IGuardrailReviewReceipt,
  IGuardrailContextPreparation,
} from '~/types';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import {
  guardrailScanWindowSchema,
  guardrailReviewReceiptSchema,
  guardrailContextPreparationSchema,
} from '~/schema/guardrailLedger';

export function createGuardrailScanWindowModel(
  mongoose: typeof import('mongoose'),
): Model<IGuardrailScanWindow> {
  applyTenantIsolation(guardrailScanWindowSchema);
  return (
    mongoose.models.GuardrailScanWindow ||
    mongoose.model<IGuardrailScanWindow>('GuardrailScanWindow', guardrailScanWindowSchema)
  );
}

export function createGuardrailContextPreparationModel(
  mongoose: typeof import('mongoose'),
): Model<IGuardrailContextPreparation> {
  applyTenantIsolation(guardrailContextPreparationSchema);
  return (
    mongoose.models.GuardrailContextPreparation ||
    mongoose.model<IGuardrailContextPreparation>(
      'GuardrailContextPreparation',
      guardrailContextPreparationSchema,
    )
  );
}

export function createGuardrailReviewReceiptModel(
  mongoose: typeof import('mongoose'),
): Model<IGuardrailReviewReceipt> {
  applyTenantIsolation(guardrailReviewReceiptSchema);
  return (
    mongoose.models.GuardrailReviewReceipt ||
    mongoose.model<IGuardrailReviewReceipt>('GuardrailReviewReceipt', guardrailReviewReceiptSchema)
  );
}
