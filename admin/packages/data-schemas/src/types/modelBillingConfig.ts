import type { Document, Types } from 'mongoose';

export interface IModelBillingEntry {
  modelKey: string;
  creditMultiplier: number;
}

export interface IModelBillingConfig extends Document {
  singletonKey: string;
  ptuCreditMultiplier: number;
  ptuModelKey?: string | null;
  ptuBillingEntries: IModelBillingEntry[];
  scopedEndpoints: string[];
  updatedBy?: Types.ObjectId;
}
