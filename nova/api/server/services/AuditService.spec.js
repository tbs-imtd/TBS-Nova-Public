jest.mock('@librechat/api', () => ({ emitSecurityEvent: jest.fn().mockResolvedValue(undefined) }));
const mockLoggerInfo = jest.fn();
const mockLoggerWarn = jest.fn();
const mockAuditEventEmit = jest.fn();
const mockSpanEnd = jest.fn();
const mockSpanSetAttribute = jest.fn();
const mockSpanSetStatus = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: mockLoggerInfo,
    warn: mockLoggerWarn,
  },
}));

jest.mock('@opentelemetry/api', () => ({
  SpanStatusCode: {
    ERROR: 'ERROR',
    OK: 'OK',
  },
  trace: {
    getTracer: () => ({
      startActiveSpan: (_name, callback) =>
        callback({
          end: mockSpanEnd,
          setAttribute: mockSpanSetAttribute,
          setStatus: mockSpanSetStatus,
        }),
    }),
  },
}));

jest.mock('@opentelemetry/api-logs', () => ({
  SeverityNumber: {
    INFO: 'INFO',
    WARN: 'WARN',
    ERROR: 'ERROR',
  },
  logs: {
    getLogger: () => ({
      emit: mockAuditEventEmit,
    }),
  },
}));

const {
  REDACTED,
  flattenAuditMetadata,
  sanitizeMetadata,
  summarizeFiles,
  summarizeUsage,
  trackChatRejected,
  trackAuditEvent,
  trackMCPClassificationDecision,
  trackMSIPUploadBlocked,
} = require('./AuditService');

describe('AuditService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('redacts sensitive audit metadata', () => {
    const result = sanitizeMetadata({
      text: 'hello',
      prompt: 'system prompt',
      filename: 'report.pdf',
      apiKey: 'secret-key',
      nested: {
        oauth_client_secret: 'oauth-secret',
        safeValue: 'safe',
      },
    });

    expect(result).toEqual({
      text: REDACTED,
      prompt: REDACTED,
      filename: REDACTED,
      apiKey: REDACTED,
      nested: {
        oauth_client_secret: REDACTED,
        safeValue: 'safe',
      },
    });
  });

  it('aggregates usage and file summaries', () => {
    const usage = summarizeUsage([
      { model: 'gpt-4o', input_tokens: 10, output_tokens: 4 },
      { model: 'gpt-4o', input_tokens: 6, output_tokens: 2 },
      { model: 'o3-mini', input_tokens: 5, output_tokens: 3 },
    ]);

    const files = summarizeFiles([
      { bytes: 10, type: 'text/plain', metadata: { detectedClassification: 'unclassified' } },
      { bytes: 15, type: 'application/pdf', metadata: { chatClassification: 'protected_b' } },
    ]);

    expect(usage).toEqual({
      inputTokens: 21,
      outputTokens: 9,
      modelBreakdown: [
        { model: 'gpt-4o', inputTokens: 16, outputTokens: 6 },
        { model: 'o3-mini', inputTokens: 5, outputTokens: 3 },
      ],
    });
    expect(files).toEqual({
      filesAttached: true,
      fileCount: 2,
      totalFileBytes: 25,
      fileTypes: ['text/plain', 'application/pdf'],
      fileClassifications: ['unclassified', 'protected_b'],
    });
  });

  it('marks rejected chat requests as handled and logs sanitized payloads', async () => {
    const req = {
      body: {
        conversationId: 'convo-1',
        messageId: 'msg-1',
        endpoint: 'agents',
        text: 'user text must not be logged',
      },
      headers: {},
      originalUrl: '/api/agents/chat',
      user: { id: 'user-1', role: 'user', provider: 'local' },
    };

    const event = await trackChatRejected(req, {
      reason: 'validation_denied',
      errorCode: 'model_missing',
      httpStatus: 400,
    });

    expect(req.auditBusinessEventHandled).toBe(true);
    expect(event.metadata).toMatchObject({
      reason: 'validation_denied',
      errorCode: 'model_missing',
      conversationId: 'convo-1',
      userMessageId: 'msg-1',
    });
    expect(mockLoggerInfo).toHaveBeenCalledWith(
      'audit.chat.rejected',
      expect.objectContaining({
        eventName: 'audit.chat.rejected',
        auditEventName: 'audit.chat.rejected',
        auditCategory: 'chat',
        auditOutcome: 'rejected',
        metadata: expect.not.objectContaining({
          text: expect.anything(),
        }),
      }),
    );
  });

  it('sanitizes structured audit metadata before emission', async () => {
    const req = {
      headers: {},
      originalUrl: '/api/user/settings/audit',
      user: { id: 'user-1', role: 'user', provider: 'local' },
    };

    const event = await trackAuditEvent(req, {
      eventName: 'audit.user.settings_updated',
      category: 'settings',
      outcome: 'success',
      metadata: {
        settingKey: 'autoScroll',
        oldValue: false,
        newValue: true,
        filename: 'should-not-log.txt',
      },
    });

    expect(event.metadata).toEqual({
      settingKey: 'autoScroll',
      oldValue: false,
      newValue: true,
      filename: REDACTED,
    });
    expect(mockSpanSetStatus).toHaveBeenCalled();
    expect(mockSpanEnd).toHaveBeenCalled();
  });

  it('records a correlated redacted MCP classification decision', async () => {
    const event = await trackMCPClassificationDecision({
      correlationId: 'correlation-1',
      tenantId: 'tenant-1',
      entraObjectId: 'entra-user-1',
      novaUserId: 'nova-user-1',
      conversationId: 'conversation-1',
      classification: 'protected_b',
      serverName: 'm365-classified',
      toolName: 'classified-file-open',
      outcome: 'rejected',
      query: 'must-not-be-recorded',
      body: 'must-not-be-recorded',
    });

    expect(event).toMatchObject({
      eventName: 'audit.mcp.classification.decision',
      category: 'mcp',
      outcome: 'rejected',
      actorId: 'nova-user-1',
      correlationId: 'correlation-1',
      metadata: {
        tenantId: 'tenant-1',
        entraObjectId: 'entra-user-1',
        conversationId: 'conversation-1',
        classification: 'protected_b',
        serverName: 'm365-classified',
        toolName: 'classified-file-open',
      },
    });
    expect(event.metadata).not.toHaveProperty('query');
    expect(event.metadata).not.toHaveProperty('body');
  });

  it('flattens audit metadata for telemetry-friendly log dimensions', () => {
    expect(
      flattenAuditMetadata({
        classification: 'protected_b',
        modelBreakdown: [
          { model: 'gpt-4o', inputTokens: 10, outputTokens: 4 },
          { model: 'o3-mini', inputTokens: 5, outputTokens: 2 },
        ],
        fileSummary: {
          fileCount: 2,
          fileTypes: ['application/pdf', 'text/plain'],
        },
      }),
    ).toEqual({
      'auditMetadata.classification': 'protected_b',
      'auditMetadata.modelBreakdown':
        '[{"model":"gpt-4o","inputTokens":10,"outputTokens":4},{"model":"o3-mini","inputTokens":5,"outputTokens":2}]',
      'auditMetadata.fileSummary.fileCount': 2,
      'auditMetadata.fileSummary.fileTypes': '["application/pdf","text/plain"]',
    });
  });

  it('logs audit-friendly aliases for Application Insights filtering', () => {
    const req = {
      headers: {},
      originalUrl: '/api/agents/chat',
      user: { id: 'user-1', role: 'user', provider: 'local' },
    };

    trackAuditEvent(req, {
      eventName: 'audit.chat.completed',
      category: 'chat',
      outcome: 'success',
      metadata: {
        classification: 'protected_b',
        fileSummary: {
          fileCount: 1,
        },
      },
    });

    expect(mockLoggerInfo).toHaveBeenCalledWith(
      'audit.chat.completed',
      expect.objectContaining({
        audit: true,
        auditEventName: 'audit.chat.completed',
        auditCategory: 'chat',
        auditOutcome: 'success',
        auditGroup: 'chat.success',
        auditActorId: 'user-1',
        auditActorRole: 'user',
        auditRoute: '/api/agents/chat',
        'auditMetadata.classification': 'protected_b',
        'auditMetadata.fileSummary.fileCount': 1,
        metadata: {
          classification: 'protected_b',
          fileSummary: {
            fileCount: 1,
          },
        },
      }),
    );
  });

  it('emits audit events as Application Insights custom events', () => {
    const req = {
      headers: {},
      originalUrl: '/api/auth/login',
      user: { id: 'user-1', role: 'user', provider: 'openid' },
    };

    trackAuditEvent(req, {
      eventName: 'audit.auth.login_succeeded',
      category: 'auth',
      outcome: 'success',
      metadata: {
        loginMethod: 'openid',
        twoFactorEnabled: false,
      },
    });

    expect(mockAuditEventEmit).toHaveBeenCalledWith({
      body: 'audit.auth.login_succeeded',
      severityNumber: 'INFO',
      attributes: expect.objectContaining({
        'microsoft.custom_event.name': 'audit.auth.login_succeeded',
        audit: true,
        auditEventName: 'audit.auth.login_succeeded',
        auditCategory: 'auth',
        auditOutcome: 'success',
        auditActorId: 'user-1',
        auditRoute: '/api/auth/login',
        authProvider: 'openid',
        'auditMetadata.loginMethod': 'openid',
        'auditMetadata.twoFactorEnabled': false,
      }),
    });
    expect(mockAuditEventEmit.mock.calls[0][0].attributes.metadata).toBeUndefined();
  });

  it('warns instead of failing the request when custom event emission throws', () => {
    mockAuditEventEmit.mockImplementationOnce(() => {
      throw new Error('emit failed');
    });

    const req = {
      headers: {},
      originalUrl: '/api/user/settings/audit',
      user: { id: 'user-1', role: 'user', provider: 'local' },
    };

    expect(() =>
      trackAuditEvent(req, {
        eventName: 'audit.user.settings_updated',
        category: 'settings',
        outcome: 'success',
        metadata: {
          settingKey: 'autoScroll',
        },
      }),
    ).not.toThrow();

    expect(mockLoggerWarn).toHaveBeenCalledWith(
      '[AuditService] Failed to emit audit custom event',
      {
        eventName: 'audit.user.settings_updated',
        error: 'emit failed',
      },
    );
    expect(mockSpanEnd).toHaveBeenCalled();
  });

  it('emits high-severity MSIP upload blocks as ERROR security events with file name', async () => {
    const req = {
      body: {
        conversationId: 'convo-1',
        endpoint: 'agents',
      },
      headers: {},
      originalUrl: '/api/files',
      sessionID: 'session-1',
      user: {
        id: 'user-1',
        email: 'user@example.com',
        role: 'user',
        provider: 'openid',
        tenantId: 'tenant-1',
      },
    };

    const event = await trackMSIPUploadBlocked(req, {
      fileId: 'file-1',
      fileName: 'classified.docx',
      bytes: 123,
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      source: 'agents',
      detectedClassification: 'secret',
      msipLabelGuid: 'abcdef00-0000-4000-8000-000000000016',
      msipLabelName: 'Cabinet Confidences',
      msipLabelEnabled: false,
      unrecognizedLabel: false,
      errorCode: 'upload_document_classification_blocked',
      rejectionReason: 'Files above Protected B are not allowed.',
    });

    expect(event.metadata).toMatchObject({
      securitySeverity: 'high',
      userIdentifier: 'user@example.com',
      fileName: 'classified.docx',
      conversationId: 'convo-1',
      sessionId: 'session-1',
      tenantId: 'tenant-1',
      msipLabelGuid: 'abcdef00-0000-4000-8000-000000000016',
      msipLabelName: 'Cabinet Confidences',
      msipLabelEnabled: false,
    });
    expect(mockAuditEventEmit).toHaveBeenCalledWith(
      expect.objectContaining({
        body: 'audit.security.msip_upload_blocked',
        severityNumber: 'ERROR',
        attributes: expect.objectContaining({
          auditCategory: 'security',
          auditOutcome: 'rejected',
          'auditMetadata.securitySeverity': 'high',
          'auditMetadata.fileName': 'classified.docx',
        }),
      }),
    );
  });
});
