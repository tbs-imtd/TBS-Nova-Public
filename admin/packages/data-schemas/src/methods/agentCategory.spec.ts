import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type * as t from '~/types';
import { createAgentCategoryMethods } from './agentCategory';
import agentCategorySchema from '~/schema/agentCategory';

let mongoServer: MongoMemoryServer;
let AgentCategory: mongoose.Model<t.IAgentCategory>;
let methods: ReturnType<typeof createAgentCategoryMethods>;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  AgentCategory =
    mongoose.models.AgentCategory || mongoose.model('AgentCategory', agentCategorySchema);
  methods = createAgentCategoryMethods(mongoose);
  await mongoose.connect(mongoUri);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

describe('AgentCategory methods', () => {
  test('creates custom categories as active rows', async () => {
    const category = await methods.createCategory({
      value: 'briefing-notes',
      label: 'Briefing Notes',
      description: 'Summaries and briefing materials',
      custom: true,
      isActive: true,
    });

    expect(category.value).toBe('briefing-notes');
    expect(category.custom).toBe(true);
    expect(category.isActive).toBe(true);
  });

  test('ensureDefaultCategories leaves custom archived categories untouched', async () => {
    await AgentCategory.create({
      value: 'briefing-notes',
      label: 'Briefing Notes',
      description: 'Summaries and briefing materials',
      custom: true,
      isActive: false,
      order: 99,
    });

    await methods.ensureDefaultCategories();

    const customCategory = await methods.findCategoryByValue('briefing-notes');
    expect(customCategory).toBeTruthy();
    expect(customCategory?.custom).toBe(true);
    expect(customCategory?.isActive).toBe(false);
    expect(customCategory?.label).toBe('Briefing Notes');

    const defaultCategory = await methods.findCategoryByValue('general');
    expect(defaultCategory).toBeTruthy();
    expect(defaultCategory?.custom).toBe(false);
    expect(defaultCategory?.isActive).toBe(true);
  });
});
