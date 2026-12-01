const mockGetReleaseInfo = jest.fn();

jest.mock('~/server/utils/release', () => ({
  getReleaseInfo: (...args) => mockGetReleaseInfo(...args),
}));

const request = require('supertest');
const express = require('express');
const releaseRoute = require('../release');

describe('GET /api/release', () => {
  it('returns uncached release metadata without authentication', async () => {
    mockGetReleaseInfo.mockReturnValue({
      id: 'abcdef1234567890',
      version: 'v1.3.0',
      commit: 'abcdef1234567890',
      buildDate: '2026-09-08T12:00:00Z',
    });
    const app = express();
    app.use('/api/release', releaseRoute);

    const response = await request(app).get('/api/release').expect(200);

    expect(response.headers['cache-control']).toBe('no-store, no-cache, must-revalidate');
    expect(response.headers.pragma).toBe('no-cache');
    expect(response.headers.expires).toBe('0');
    expect(response.body).toEqual({
      id: 'abcdef1234567890',
      version: 'v1.3.0',
      commit: 'abcdef1234567890',
      buildDate: '2026-09-08T12:00:00Z',
    });
  });
});
