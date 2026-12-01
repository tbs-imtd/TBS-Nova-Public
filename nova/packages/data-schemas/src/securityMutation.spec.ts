import mongoose, { Schema } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { installSecurityMutationAudit, configureSecurityMutationAudit } from './securityMutation';

describe('business mutation security audit', () => {
  let server: MongoMemoryReplSet;
  const connection = new mongoose.Mongoose();
  installSecurityMutationAudit(connection);
  const model = connection.model(
    'User',
    new Schema({ name: String, password: { type: String, select: false } }),
  );
  const observer = jest.fn().mockResolvedValue(undefined);
  beforeAll(async () => {
    server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connection.connect(server.getUri());
    await model.init();
  });
  afterAll(async () => {
    configureSecurityMutationAudit(undefined);
    await connection.disconnect();
    await server?.stop();
  });
  beforeEach(async () => {
    configureSecurityMutationAudit(undefined);
    await model.deleteMany({});
    observer.mockClear();
    configureSecurityMutationAudit(observer);
  });

  it('records confirmed field changes without values and suppresses no-op updates', async () => {
    const user = await model.create({ name: 'secret-canary', password: 'old-secret' });
    expect(observer).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ADD', resourceId: user.id }),
    );
    observer.mockClear();
    await model.updateOne({ _id: user._id }, { $set: { password: 'new-secret' } });
    expect(observer).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MODIFY', changedFields: ['password'] }),
    );
    expect(JSON.stringify(observer.mock.calls)).not.toMatch(/secret/);
    observer.mockClear();
    await model.updateOne({ _id: user._id }, { $set: { password: 'new-secret' } });
    expect(observer).not.toHaveBeenCalled();
  });

  it('does not publish rolled-back writes and publishes only after commit', async () => {
    const session = await connection.startSession();
    session.startTransaction();
    await model.create([{ name: 'discard' }], { session });
    expect(observer).not.toHaveBeenCalled();
    await session.abortTransaction();
    expect(observer).not.toHaveBeenCalled();
    session.startTransaction();
    await model.create([{ name: 'commit' }], { session });
    expect(observer).not.toHaveBeenCalled();
    await session.commitTransaction();
    expect(observer).toHaveBeenCalledTimes(1);
    await session.endSession();
  });

  it('records upserts even when they change the lookup field', async () => {
    await model.updateOne({ name: 'before' }, { $set: { name: 'after' } }, { upsert: true });
    expect(observer).toHaveBeenCalledWith(expect.objectContaining({ action: 'ADD' }));
  });

  it('records successful writes in a partially rejected unordered bulk', async () => {
    const user = await model.create({ name: 'before' });
    observer.mockClear();
    await expect(
      model.bulkWrite(
        [
          { updateOne: { filter: { _id: user._id }, update: { $set: { name: 'after' } } } },
          { insertOne: { document: { _id: user._id, name: 'duplicate' } } },
        ],
        { ordered: false },
      ),
    ).rejects.toThrow();
    expect(observer).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MODIFY', resourceId: user.id, changedFields: ['name'] }),
    );
  });

  it('captures bulk and multi-update field differences without submitted no-op fields', async () => {
    const first = await model.create({ name: 'same', password: 'before' });
    const second = await model.create({ name: 'same', password: 'before' });
    observer.mockClear();
    await model.updateMany({}, { $set: { name: 'same', password: 'after' } });
    expect(observer).toHaveBeenCalledTimes(2);
    expect(
      observer.mock.calls.every(
        ([event]) => JSON.stringify(event.changedFields) === '["password"]',
      ),
    ).toBe(true);
    observer.mockClear();
    await model.bulkWrite([
      { updateOne: { filter: { _id: first._id }, update: { $set: { name: 'changed' } } } },
      { deleteOne: { filter: { _id: second._id } } },
    ]);
    expect(observer).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MODIFY', resourceId: first.id, changedFields: ['name'] }),
    );
    expect(observer).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REMOVE', resourceId: second.id }),
    );
  });
});
