import type { Document, Types } from 'mongoose';

export type ServiceUsageCoverage = 'measured' | 'estimated' | 'unavailable';
export type ServiceUsageOutcome = 'success' | 'error' | 'timeout';
export type ServiceUsageBillingStatus = 'pending' | 'processing' | 'recorded' | 'failed';

export interface IServiceUsageMetric {
  metric: string;
  unit: string;
  value: number;
}

export interface IServiceUsageEvent extends Document {
  _id: Types.ObjectId;
  schemaVersion: number;
  eventId: string;
  occurredAt: Date;
  user: Types.ObjectId;
  service: string;
  operation: string;
  requestId?: string;
  serviceRequestId?: string;
  conversationId?: string;
  messageId?: string;
  runId?: string;
  classification: 'unclassified' | 'protected_b';
  interactionMode: 'chat' | 'work' | 'unknown';
  durationMs?: number;
  outcome: ServiceUsageOutcome;
  coverage: ServiceUsageCoverage;
  usage: IServiceUsageMetric[];
  source: {
    component: string;
    adapterVersion: number;
    serviceVersion?: string;
  };
  costCad: number;
  creditValue: number;
  billableToUser: false;
  billingStatus?: ServiceUsageBillingStatus;
  billingUpdatedAt?: Date;
  pricingPolicyVersion?: string;
  createdAt: Date;
}
