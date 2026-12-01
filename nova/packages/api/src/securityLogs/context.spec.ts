import express from 'express';
import type { AddressInfo } from 'net';
import {
  configureSecurityEmitter,
  emitSecurityEvent,
  securityContextMiddleware,
  securitySessionId,
  securityUserId,
} from './context';
import { securityOutcomeMiddleware } from './middleware';

async function get(app: express.Express, path: string, headers?: { [key: string]: string }) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`,
      { headers },
    );
    await response.text();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe('security request context', () => {
  const sink = jest.fn().mockResolvedValue(undefined);
  beforeEach(() => {
    sink.mockClear();
    configureSecurityEmitter(sink);
  });
  afterEach(() => configureSecurityEmitter(undefined));

  it('ignores spoofed forwarding and correlation headers without trusted proxies', async () => {
    const app = express();
    app.use(securityContextMiddleware);
    app.get('/', async (_req, res) => {
      await emitSecurityEvent({ eventName: 'audit.transaction' });
      res.sendStatus(200);
    });
    await get(app, '/', { 'X-Forwarded-For': '192.0.2.7', 'X-Correlation-Id': 'secret-canary' });
    expect(sink.mock.calls[0][0]).toMatchObject({ forwardedIP: '', sourceUserId: '' });
    expect(sink.mock.calls[0][0].requestId).toMatch(/^[a-f0-9-]{36}$/);
    expect(JSON.stringify(sink.mock.calls)).not.toContain('secret-canary');
  });

  it('records access denials once without treating a validation response as authorization failure', async () => {
    const app = express();
    app.use(securityContextMiddleware, securityOutcomeMiddleware);
    app.get('/denied', (_req, res) => {
      res.sendStatus(403);
    });
    app.get('/invalid', (_req, res) => {
      res.sendStatus(400);
    });
    app.get('/specific', async (_req, res) => {
      await emitSecurityEvent({
        eventName: 'audit.security.msip_upload_blocked',
        outcome: 'rejected',
      });
      res.sendStatus(403);
    });
    await get(app, '/denied');
    await get(app, '/invalid');
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink.mock.calls[0][0].eventName).toBe('audit.access.denied');
    sink.mockClear();
    await get(app, '/specific');
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink.mock.calls[0][0].eventName).toBe('audit.security.msip_upload_blocked');
  });

  it('hashes session identifiers deterministically without retaining usable credentials', () => {
    expect(securitySessionId('private-session')).toHaveLength(64);
    expect(securitySessionId('private-session')).toBe(securitySessionId('private-session'));
    expect(securitySessionId('private-session')).not.toBe(securitySessionId('another-session'));
  });

  it('uses verified Entra issuer/object identities and otherwise the Nova user ID', () => {
    const tenant = '12345678-1234-1234-1234-123456789012';
    const object = '23456789-1234-1234-1234-123456789012';
    const user = {
      id: 'nova-user',
      provider: 'openid',
      openidIssuer: `https://login.microsoftonline.com/${tenant}/v2.0`,
      idOnTheSource: object,
    };
    expect(securityUserId(user)).toBe(`${tenant}:${object}`);
    expect(securityUserId({ ...user, openidIssuer: 'https://unrelated.example' })).toBe(
      'nova-user',
    );
    expect(securityUserId({ ...user, idOnTheSource: undefined })).toBe('nova-user');
    expect(securityUserId()).toBe('');
  });
});
