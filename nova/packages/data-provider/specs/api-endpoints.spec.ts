/**
 * @jest-environment jsdom
 */
import {
  agentBuilderCatalogSearch,
  agentBuilderManifest,
  buildLoginRedirectUrl,
} from '../src/api-endpoints';

describe('buildLoginRedirectUrl', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('builds a login URL from explicit args', () => {
    const result = buildLoginRedirectUrl('/c/new', '?q=hello', '');
    expect(result).toBe('/login?redirect_to=%2Fc%2Fnew%3Fq%3Dhello');
  });

  it('encodes complex paths with query and hash', () => {
    const result = buildLoginRedirectUrl('/c/new', '?q=hello&submit=true', '#section');
    expect(result).toContain('redirect_to=');
    const encoded = result.split('redirect_to=')[1];
    expect(decodeURIComponent(encoded)).toBe('/c/new?q=hello&submit=true#section');
  });

  it('falls back to window.location when no args provided', () => {
    window.history.replaceState({}, '', '/c/abc123?model=gpt-4#msg-5');
    const result = buildLoginRedirectUrl();
    const encoded = result.split('redirect_to=')[1];
    expect(decodeURIComponent(encoded)).toBe('/c/abc123?model=gpt-4#msg-5');
  });

  it('returns plain /login when all location parts are empty (root)', () => {
    window.history.replaceState({}, '', '/');
    const result = buildLoginRedirectUrl();
    expect(result).toBe('/login');
  });

  it('returns plain /login when pathname is /login (prevents recursive redirect)', () => {
    const result = buildLoginRedirectUrl('/login', '?redirect_to=%2Fc%2Fnew', '');
    expect(result).toBe('/login');
  });

  it('returns plain /login when window.location is already /login', () => {
    window.history.replaceState({}, '', '/login?redirect_to=%2Fc%2Fabc');
    const result = buildLoginRedirectUrl();
    expect(result).toBe('/login');
  });

  it('returns plain /login for /login sub-paths', () => {
    const result = buildLoginRedirectUrl('/login/2fa', '', '');
    expect(result).toBe('/login');
  });

  it('returns plain /login for basename-prefixed /login (e.g. /librechat/login)', () => {
    window.history.replaceState({}, '', '/librechat/login?redirect_to=%2Fc%2Fabc');
    const result = buildLoginRedirectUrl();
    expect(result).toBe('/login');
  });

  it('returns plain /login for basename-prefixed /login sub-paths', () => {
    const result = buildLoginRedirectUrl('/librechat/login/2fa', '', '');
    expect(result).toBe('/login');
  });

  it('returns plain /login for root path (no pointless redirect_to=/)', () => {
    const result = buildLoginRedirectUrl('/', '', '');
    expect(result).toBe('/login');
    expect(result).not.toContain('redirect_to');
  });

  it('does NOT match paths where "login" is a substring of a segment', () => {
    const result = buildLoginRedirectUrl('/c/loginhistory', '', '');
    expect(result).toContain('redirect_to=');
    expect(decodeURIComponent(result.split('redirect_to=')[1])).toBe('/c/loginhistory');
  });
});

describe('agentBuilderCatalogSearch', () => {
  it('encodes classification, catalog kind, query, and limit', () => {
    const result = agentBuilderCatalogSearch({
      dataClassification: 'protected_b',
      kind: 'skill',
      q: 'policy & briefing / notes',
      limit: 12,
    });
    const url = new URL(result, 'http://nova.local');

    expect(url.pathname).toBe('/api/agents/builder/catalog/search');
    expect(url.searchParams.get('dataClassification')).toBe('protected_b');
    expect(url.searchParams.get('kind')).toBe('skill');
    expect(url.searchParams.get('q')).toBe('policy & briefing / notes');
    expect(url.searchParams.get('limit')).toBe('12');
  });
});

describe('agentBuilderManifest', () => {
  it('uses the shared dataClassification parameter contract', () => {
    const result = agentBuilderManifest({ dataClassification: 'protected_b' });
    const url = new URL(result, 'http://nova.local');

    expect(url.pathname).toBe('/api/agents/builder/manifest');
    expect(url.searchParams.get('dataClassification')).toBe('protected_b');
  });
});
