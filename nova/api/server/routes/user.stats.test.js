const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { SystemRoles } = require('librechat-data-provider');

jest.mock('~/server/middleware', () => ({
  ...jest.requireActual('~/server/middleware'),
  requireJwtAuth: (_req, _res, next) => next(),
}));

let app;
let mongoServer;
let User;
let Message;
let Transaction;
let Agent;
let Conversation;
let testUser;
let currentTestUser;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({
    instance: {
      ip: '127.0.0.1',
    },
  });
  await mongoose.connect(mongoServer.getUri());

  const dbModels = require('~/db/models');
  User = dbModels.User;
  Message = dbModels.Message;
  Transaction = dbModels.Transaction;
  Agent = dbModels.Agent;
  Conversation = dbModels.Conversation;

  app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (currentTestUser) {
      req.user = {
        ...(currentTestUser.toObject ? currentTestUser.toObject() : currentTestUser),
        id: currentTestUser._id.toString(),
        _id: currentTestUser._id,
        name: currentTestUser.name,
        role: currentTestUser.role,
      };
    }
    next();
  });

  const userRoutes = require('./user');
  app.use('/api/user', userRoutes);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  testUser = await User.create({
    email: 'user@example.com',
    name: 'User',
    role: SystemRoles.USER,
    accountType: 'Plus',
  });
  currentTestUser = testUser;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('User stats route', () => {
  it('returns 30-day usage with model and agent breakdowns', async () => {
    const now = new Date();
    const twoDaysAgo = new Date(now);
    twoDaysAgo.setDate(now.getDate() - 2);
    const fiveDaysAgo = new Date(now);
    fiveDaysAgo.setDate(now.getDate() - 5);
    await Message.create({
      messageId: 'msg-1',
      conversationId: 'convo-1',
      user: testUser._id.toString(),
      isCreatedByUser: true,
      createdAt: now,
      updatedAt: now,
    });

    await Transaction.create({
      user: testUser._id,
      tokenType: 'prompt',
      rawAmount: -100,
      tokenValue: -2000000,
      model: 'gpt-4o',
      createdAt: twoDaysAgo,
      updatedAt: twoDaysAgo,
    });

    await Transaction.create({
      user: testUser._id,
      tokenType: 'completion',
      rawAmount: -50,
      tokenValue: -1000000,
      model: 'gpt-4o-mini',
      createdAt: fiveDaysAgo,
      updatedAt: fiveDaysAgo,
    });

    await Agent.create({
      id: 'agent-1',
      name: 'Agent One',
      provider: 'openai',
      model: 'gpt-4o',
      author: testUser._id,
    });

    await Conversation.create({
      conversationId: 'convo-1',
      user: testUser._id.toString(),
      endpoint: 'agents',
      model: 'gpt-4o',
      agent_id: 'agent-1',
      createdAt: now,
      updatedAt: now,
    });

    await Transaction.create({
      user: testUser._id,
      tokenType: 'prompt',
      rawAmount: -20,
      tokenValue: -500000,
      model: 'gpt-4o',
      endpoint: 'agents',
      agent_id: 'agent-1',
      createdAt: twoDaysAgo,
      updatedAt: twoDaysAgo,
    });

    const res = await request(app).get('/api/user/profile/stats');
    expect(res.status).toBe(200);
    expect(res.body.usage.tokens).toBe(170);
    expect(res.body.usage.cost).toBe('3.50');
    expect(res.body.user.lastSeen).toBe(now.toISOString());
    expect(res.body.usage.daily).toHaveLength(30);

    const byModel = res.body.usage.byModel.reduce((acc, item) => {
      acc[item.model] = item;
      return acc;
    }, {});

    expect(byModel['gpt-4o'].tokens).toBe(120);
    expect(byModel['gpt-4o'].cost).toBe('2.50');
    expect(byModel['gpt-4o-mini'].tokens).toBe(50);

    const byAgent = res.body.usage.byAgent.find((item) => item.agent_id === 'agent-1');
    expect(byAgent.name).toBe('Agent One');
    expect(byAgent.tokens).toBe(20);
    expect(byAgent.cost).toBe('0.50');

    const targetDate = twoDaysAgo.toISOString().split('T')[0];
    const dailyEntry = res.body.usage.daily.find((day) => day.date === targetDate);
    expect(dailyEntry.tokens).toBe(120);
    expect(dailyEntry.cost).toBe('2.50');

    expect(res.body.activity.monthlyConversations).toBe(1);
    expect(res.body.activity.last30DaysMessages).toBe(1);
    expect(res.body.activity.activeDays).toBe(1);
    expect(res.body.activity.daily).toHaveLength(30);
    expect(
      res.body.activity.daily.find((day) => day.date === now.toISOString().split('T')[0]),
    ).toMatchObject({ messages: 1 });
    expect(res.body.activity.byModel[0]).toEqual({ model: 'gpt-4o', conversations: 1 });
    expect(res.body.activity.byAgent[0]).toEqual({
      agent_id: 'agent-1',
      name: 'Agent One',
      conversations: 1,
    });
  });
});
