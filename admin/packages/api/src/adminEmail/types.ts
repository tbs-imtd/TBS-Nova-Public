import type { IUser, IAdminEmail } from '@librechat/data-schemas';
import type { Model, Types } from 'mongoose';

/** User fields loaded for each recipient (and search result); nothing else is read. */
export type AdminEmailRecipient = Pick<IUser, '_id' | 'name' | 'username' | 'email'>;

export interface AdminEmailModels {
  AdminEmail: Model<IAdminEmail>;
  User: Model<IUser>;
}

/** Authenticated administrator creating a send; never taken from the request body. */
export interface AdminEmailActor {
  userId: Types.ObjectId | string;
  name?: string | null;
  /** Used as the stored display name when `name` is empty; the email address never is. */
  username?: string | null;
  role?: string | null;
  provider?: string | null;
  auditCorrelationId?: string | null;
  /** Tenant of the creating request; defaults to the current tenant context when omitted. */
  tenantId?: string | null;
}

/** One individual message; recipients are never grouped into To/CC/BCC lists. */
export interface AdminEmailOutgoingMessage {
  to: { name: string; address: string };
  subject: string;
  html: string;
  text: string;
}

/** Transport created once per job; `close()` is always called when the job ends. */
export interface AdminEmailSender {
  send(message: AdminEmailOutgoingMessage): Promise<void>;
  close(): void | Promise<void>;
}

export interface AdminEmailRunnerDeps extends AdminEmailModels {
  createSender: () => AdminEmailSender;
  /** Renders the complete branded HTML document for a message. */
  renderDocument: (content: { subject: string; body: string }) => Promise<string>;
  isEmailConfigured: () => boolean;
  /** Called once a job reaches a final status (audit); errors are logged and swallowed. */
  onJobSettled?: (job: IAdminEmail) => void | Promise<void>;
  /** Maximum messages in flight at once (default 2). */
  concurrency?: number;
  /** Recipients loaded and recorded per batch (default 25). */
  batchSize?: number;
  /** Upper bound on messages started per minute; `0`/`undefined` disables pacing. */
  maxMessagesPerMinute?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export interface AdminEmailRunner {
  /** Starts draining queued jobs, or flags another pass if a drain is already running. Never throws. */
  kick(): void;
  /** Marks jobs left `sending` by a previous process as `interrupted`; returns how many. Call at boot before `kick()`. */
  recoverInterrupted(): Promise<number>;
  /** Stops after the in-flight batch (job finalized `interrupted`); resolves when idle or after `timeoutMs`. */
  stop(timeoutMs?: number): Promise<void>;
  /** Resolves once no drain loop is running. */
  whenIdle(): Promise<void>;
}
