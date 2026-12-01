const express = require('express');
const request = require('supertest');
const replicaHeader = require('./replicaHeader');

describe('replica response header', () => {
  it('identifies the same process on successful and failed requests without trusting client headers', async () => {
    const app = express();
    app.use(replicaHeader);
    app.get('/health', (_req, res) => res.sendStatus(200));
    app.get('/unavailable', (_req, res) => res.sendStatus(503));

    const healthy = await request(app).get('/health').expect(200);
    const unavailable = await request(app)
      .get('/unavailable')
      .set('X-Nova-Replica', 'client-controlled')
      .expect(503);

    expect(healthy.headers['x-nova-replica']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(unavailable.headers['x-nova-replica']).toBe(healthy.headers['x-nova-replica']);
  });
});
