const express = require('express');
const passport = require('passport');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const jwtLogin = require('./jwtStrategy');

jest.mock('~/models', () => ({
  getUserById: jest.fn(async (id) => (id === 'review-user' ? { _id: id, role: 'USER' } : null)),
  updateUser: jest.fn(),
}));

describe('jwtLogin identity-claim boundary', () => {
  let app;
  beforeEach(() => {
    const auth = new passport.Passport();
    auth.use('jwt', jwtLogin());
    app = express();
    app.use(auth.initialize());
    app.get('/protected', auth.authenticate('jwt', { session: false }), (_req, res) =>
      res.sendStatus(200),
    );
  });

  it.each([{ oid: 'review-oid' }, { groups: [] }, { oid: 'review-oid', groups: ['g'] }])(
    'refuses a token signed with the login key that carries %j, even naming a real user',
    async (claims) => {
      const token = jwt.sign({ id: 'review-user', ...claims }, process.env.JWT_SECRET, {
        expiresIn: 60,
      });
      const response = await request(app).get('/protected').auth(token, { type: 'bearer' });
      expect(response.status).toBe(401);
    },
  );

  it('accepts a valid login session', async () => {
    const session = jwt.sign({ id: 'review-user' }, process.env.JWT_SECRET, { expiresIn: 60 });
    const response = await request(app).get('/protected').auth(session, { type: 'bearer' });
    expect(response.status).toBe(200);
  });
});
