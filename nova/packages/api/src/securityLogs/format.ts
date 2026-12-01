import { isIP } from 'net';
import { randomUUID } from 'crypto';
import type { SecurityLogRecord } from '@librechat/data-schemas';

export const SECURITY_EVENTS = {
  'audit.transaction': '1001',
  'audit.chat.completed': '1001',
  'audit.chat.rejected': '1001',
  'audit.guardrail.output_blocked': '4001',
  'audit.guardrail.output_unavailable': '1001',
  'audit.mcp.classification.decision': '1001',
  'audit.file.uploaded': '1002',
  'audit.file.rejected': '1002',
  'audit.file.downloaded': '1002',
  'audit.file.download_authorized': '1002',
  'audit.email.sent': '1003',
  'audit.record.changed': '1004',
  'audit.validation.failed': '1005',
  'audit.auth.login_succeeded': '2001',
  'audit.auth.invalid_api_key': '3001',
  'audit.auth.login_failed': '3002',
  'audit.auth.locked_out': '3003',
  'audit.access.denied': '4001',
  'audit.security.msip_upload_blocked': '4001',
  'audit.auth.token_issued': '5001',
  'audit.auth.logout': '5002',
  'audit.auth.token_revoked': '5002',
  'audit.auth.session_expired': '5003',
  'audit.auth.session_failed': '5004',
  'audit.group.changed': '6001',
  'audit.privilege.changed': '6002',
  'audit.account.changed': '6003',
  'audit.auth.two_factor_enabled': '6003',
  'audit.auth.two_factor_confirmed': '6003',
  'audit.auth.two_factor_disabled': '6003',
  'audit.auth.backup_codes_regenerated': '6003',
  'audit.account.enabled': '6004',
  'audit.account.disabled': '6004',
  'audit.account.password_changed': '6005',
  'audit.account.locked': '6006',
  'audit.account.unlocked': '6007',
  'audit.configuration.changed': '7001',
  'audit.privilege.elevated': '7002',
  'audit.admin.changed': '7003',
  'audit.agent.changed': '1004',
  'audit.agent.action_changed': '1004',
  'audit.agent.soft_deleted': '1004',
  'audit.agent.cluster_created': '1004',
  'audit.user.settings_updated': '1001',
  'audit.user.favorites_updated': '1004',
  'audit.user.plugins_updated': '1004',
  'audit.user.terms_accepted': '1004',
  'audit.user.api_key_created': '5001',
  'audit.user.api_key_deleted': '5002',
  'audit.error': '1001',
} as const;

export interface SecurityEventInput {
  eventName: string;
  outcome?: string;
  timestamp?: string;
  instanceId?: string;
  sessionId?: string;
  requestId?: string;
  sourceUserId?: string;
  targetUserId?: string;
  sourceIP?: string;
  forwardedIP?: string;
  resourceId?: string;
  resourceType?: string;
  reasonCode?: string;
  changedFields?: string[];
  action?: string;
}

// Identifiers are deliberately narrow; never truncate arbitrary content into an identifier.
export const safeSecurityId = (value?: string): string =>
  typeof value === 'string' && /^[A-Za-z0-9:_-]{1,160}$/.test(value) ? value : '';
const code = (value?: string) =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/.test(value) ? value : '';
export function securityIP(value?: string): string {
  if (!value) return '';
  const normalized = value.startsWith('::ffff:') ? value.slice(7) : value;
  return isIP(normalized) ? normalized.toLowerCase() : '';
}

export function formatSecurityEvent(
  input: SecurityEventInput,
  applicationId: string,
): SecurityLogRecord | null {
  const eventId = Object.prototype.hasOwnProperty.call(SECURITY_EVENTS, input.eventName)
    ? SECURITY_EVENTS[input.eventName as keyof typeof SECURITY_EVENTS]
    : undefined;
  if (!eventId) return null;
  // These operational records must never inherit chat/request identity or free-form fields.
  if (
    input.eventName === 'audit.guardrail.output_blocked' ||
    input.eventName === 'audit.guardrail.output_unavailable'
  ) {
    const blocked = input.eventName === 'audit.guardrail.output_blocked';
    const reasonCode = blocked ? 'provider_content_filter' : 'empty_output';
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(input.resourceId ?? '') || input.reasonCode !== reasonCode) return null;
    input = {
      eventName: input.eventName,
      outcome: blocked ? 'rejected' : 'failure',
      timestamp: input.timestamp,
      resourceId: input.resourceId,
      resourceType: 'guardrail_output',
      reasonCode,
    };
  }
  let status: SecurityLogRecord['EventStatus'] = 'SUCCESS';
  if (input.outcome === 'failure' || input.outcome === 'failed') status = 'ERROR';
  else if (['rejected', 'denied'].includes(input.outcome ?? '')) status = 'FAILURE';
  let level: SecurityLogRecord['LogLevel'] = status === 'ERROR' ? 'ERROR' : 'INFO';
  if (eventId.startsWith('3') || eventId === '4001') level = 'WARNING';
  const fields = (input.changedFields ?? [])
    .filter((field) => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(field))
    .slice(0, 50);
  const time = input.timestamp ? new Date(input.timestamp) : new Date();
  const actions = ['ADD', 'REMOVE', 'DISABLE', 'ENABLE', 'MODIFY', 'REVOCATION', 'RENEWAL'];
  return {
    EventTime: Number.isFinite(+time) ? time.toISOString() : new Date().toISOString(),
    LogLevel: level,
    EventID: eventId,
    ApplicationID: applicationId,
    SourceIP: securityIP(input.sourceIP),
    XForwardedforIP: securityIP(input.forwardedIP),
    CorrelationID: safeSecurityId(input.sessionId),
    SourceUserID: safeSecurityId(input.sourceUserId),
    TargetUserID: safeSecurityId(input.targetUserId),
    EventStatus: status,
    EventAction: actions.includes(input.action ?? '') ? input.action! : '',
    EventText: JSON.stringify({
      eventName: input.eventName,
      eventInstanceId: safeSecurityId(input.instanceId) || randomUUID(),
      requestId: safeSecurityId(input.requestId),
      resourceId: safeSecurityId(input.resourceId),
      resourceType: code(input.resourceType),
      reasonCode: code(input.reasonCode),
      changedFields: fields,
      sessionContext: input.sessionId ? 'available' : 'unavailable',
    }),
  };
}
