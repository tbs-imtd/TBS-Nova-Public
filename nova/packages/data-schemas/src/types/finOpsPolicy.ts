import type { Document } from 'mongoose';
import type {
  FinOpsPolicySettings,
  ModelPolicyAuthor,
  ModelPolicyScope,
} from 'librechat-data-provider';

export type PersistedFinOpsPolicyStatus = 'draft' | 'published' | 'superseded';

export interface IFinOpsPolicy extends Document {
  schemaVersion: 1;
  scope: ModelPolicyScope;
  version: number;
  status: PersistedFinOpsPolicyStatus;
  changeSummary: string;
  settings: FinOpsPolicySettings;
  createdBy: ModelPolicyAuthor;
  createdAt: Date;
  updatedBy: ModelPolicyAuthor;
  updatedAt: Date;
  publishedBy?: ModelPolicyAuthor;
  publishedAt?: Date;
  supersededAt?: Date;
  supersededByVersion?: number;
}
