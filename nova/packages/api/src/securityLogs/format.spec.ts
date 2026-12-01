import { formatSecurityEvent, SECURITY_EVENTS } from './format';
import { readSecurityLogConfig } from './config';

const env = {
  SECURITY_LOGS_ENABLED: 'true',
  DCREndpoint: 'https://nova.canadacentral-1.ingest.monitor.azure.com',
  DCRRuleId: `dcr-${'a'.repeat(32)}`,
  DCRStreamName: 'Custom-webAppLogs_CL',
};

describe('security logging contract', () => {
  it('is disabled locally and rejects incomplete or unsafe enabled configuration', () => {
    expect(readSecurityLogConfig({})).toBeNull();
    expect(readSecurityLogConfig(env)?.applicationId).toBe('Nova');
    for (const endpoint of [
      '',
      'http://localhost',
      'https://attacker.example',
      '$(DCREndpoint)',
      `${env.DCREndpoint}?key=secret`,
    ]) {
      expect(() => readSecurityLogConfig({ ...env, DCREndpoint: endpoint })).toThrow();
    }
    expect(() => readSecurityLogConfig({ ...env, DCRRuleId: '$(DCRRuleId)' })).toThrow();
  });

  it('emits exactly the DCR columns and no arbitrary metadata', () => {
    const record = formatSecurityEvent(
      {
        eventName: 'audit.auth.login_failed',
        outcome: 'rejected',
        timestamp: '2026-01-01T12:00:00Z',
        sourceIP: '::ffff:192.0.2.1',
        forwardedIP: 'malicious, 192.0.2.2',
        resourceId: 'https://host/?token=secret',
        sourceUserId: 'someone@example.com',
        reasonCode: 'Invalid password: secret',
        changedFields: ['password', 'body containing secret'],
      },
      'Nova',
    )!;
    expect(Object.keys(record)).toEqual([
      'EventTime',
      'LogLevel',
      'EventID',
      'ApplicationID',
      'SourceIP',
      'XForwardedforIP',
      'CorrelationID',
      'SourceUserID',
      'TargetUserID',
      'EventStatus',
      'EventAction',
      'EventText',
    ]);
    expect(record).toMatchObject({
      EventID: '3002',
      LogLevel: 'WARNING',
      EventStatus: 'FAILURE',
      SourceIP: '192.0.2.1',
      XForwardedforIP: '',
      SourceUserID: '',
    });
    expect(JSON.stringify(record)).not.toMatch(/secret|someone@|https:/);
    expect(JSON.parse(record.EventText).changedFields).toEqual(['password']);
  });

  it('maps every registered event and refuses invented event names', () => {
    for (const [eventName, EventID] of Object.entries(SECURITY_EVENTS)) {
      expect(
        formatSecurityEvent(
          {
            eventName,
            resourceId: '00000000-0000-4000-8000-000000000001',
            reasonCode:
              eventName === 'audit.guardrail.output_blocked'
                ? 'provider_content_filter'
                : 'empty_output',
          },
          'Nova',
        )?.EventID,
      ).toBe(EventID);
    }
    expect(formatSecurityEvent({ eventName: 'user controlled text' }, 'Nova')).toBeNull();
  });

  it.each([
    ['audit.guardrail.output_blocked', 'provider_content_filter', 'FAILURE'],
    ['audit.guardrail.output_unavailable', 'empty_output', 'ERROR'],
  ])('projects %s without chat or request identity', (eventName, reasonCode, status) => {
    const reference = '00000000-0000-4000-8000-000000000001';
    const record = formatSecurityEvent(
      {
        eventName,
        reasonCode,
        resourceId: reference,
        resourceType: 'private-content',
        sourceUserId: 'private-user',
        targetUserId: 'private-target',
        sessionId: 'private-session',
        requestId: 'private-request',
        sourceIP: '192.0.2.1',
        forwardedIP: '192.0.2.2',
        changedFields: ['private_field'],
        instanceId: '00000000-0000-4000-8000-000000000099',
        action: 'MODIFY',
        outcome: 'success',
      },
      'Nova',
    );
    expect(record).toMatchObject({
      EventStatus: status,
      SourceUserID: '',
      TargetUserID: '',
      SourceIP: '',
      XForwardedforIP: '',
      CorrelationID: '',
      EventAction: '',
    });
    expect(JSON.stringify(record)).not.toMatch(/private|192\.0\.2/);
    expect(JSON.parse(record!.EventText).eventInstanceId).not.toBe(
      '00000000-0000-4000-8000-000000000099',
    );
    expect(JSON.parse(record!.EventText)).toMatchObject({
      eventName,
      reasonCode,
      resourceId: reference,
      resourceType: 'guardrail_output',
      requestId: '',
      changedFields: [],
      sessionContext: 'unavailable',
    });
    expect(
      formatSecurityEvent(
        { eventName, reasonCode: 'private-content', resourceId: reference },
        'Nova',
      ),
    ).toBeNull();
    expect(
      formatSecurityEvent({ eventName, reasonCode, resourceId: 'private-content' }, 'Nova'),
    ).toBeNull();
  });
});
