import type { Document } from 'mongoose';
import type {
  ModelAssignmentKey,
  ModelAssignment,
  ModelBillingPolicyEntry,
  ModelPolicyAuthor,
  ModelPolicyScope,
} from 'librechat-data-provider';

export type PersistedModelPolicyStatus = 'draft' | 'published' | 'superseded';
export type PersistedModelPolicyAssignments = Partial<Record<ModelAssignmentKey, ModelAssignment>>;

export interface IModelPolicy extends Document {
  schemaVersion: 1;
  scope: ModelPolicyScope;
  version: number;
  status: PersistedModelPolicyStatus;
  catalogueVersion: string;
  changeSummary: string;
  assignments: PersistedModelPolicyAssignments;
  billing: ModelBillingPolicyEntry[];
  createdBy: ModelPolicyAuthor;
  createdAt: Date;
  updatedBy: ModelPolicyAuthor;
  updatedAt: Date;
  publishedBy?: ModelPolicyAuthor;
  publishedAt?: Date;
  supersededAt?: Date;
  supersededByVersion?: number;
}
