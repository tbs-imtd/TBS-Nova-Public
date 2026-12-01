import { Schema } from 'mongoose';
import type { Model, Mongoose } from 'mongoose';

/** Exact input contract of the IT Security DCR, not its transformed workspace table. */
export interface SecurityLogRecord {
  EventTime: string;
  LogLevel: 'INFO' | 'WARNING' | 'ERROR';
  EventID: string;
  ApplicationID: string;
  SourceIP: string;
  XForwardedforIP: string;
  CorrelationID: string;
  SourceUserID: string;
  TargetUserID: string;
  EventStatus: 'SUCCESS' | 'FAILURE' | 'ERROR';
  EventAction: string;
  EventText: string;
}

export interface SecurityLogEntry {
  _id: string;
  destination: string;
  record: SecurityLogRecord;
  state: 'pending' | 'leased' | 'dead';
  createdAt: Date;
  availableAt: Date;
  leaseUntil: Date;
  leaseOwner: string;
  attempts: number;
  failureCode: string;
}

const recordSchema = new Schema<SecurityLogRecord>(
  {
    EventTime: { type: String, required: true },
    LogLevel: { type: String, enum: ['INFO', 'WARNING', 'ERROR'], required: true },
    EventID: { type: String, required: true },
    ApplicationID: { type: String, required: true },
    SourceIP: String,
    XForwardedforIP: String,
    CorrelationID: String,
    SourceUserID: String,
    TargetUserID: String,
    EventStatus: { type: String, enum: ['SUCCESS', 'FAILURE', 'ERROR'], required: true },
    EventAction: String,
    EventText: { type: String, required: true, maxlength: 8192 },
  },
  { _id: false, strict: 'throw' },
);

const securityLogSchema = new Schema<SecurityLogEntry>(
  {
    _id: String,
    destination: { type: String, required: true },
    record: { type: recordSchema, required: true },
    state: { type: String, enum: ['pending', 'leased', 'dead'], default: 'pending' },
    createdAt: { type: Date, default: Date.now },
    availableAt: { type: Date, default: Date.now },
    leaseUntil: { type: Date, default: () => new Date(0) },
    leaseOwner: { type: String, default: '' },
    attempts: { type: Number, default: 0 },
    failureCode: { type: String, default: '' },
  },
  { strict: 'throw', bufferCommands: false },
);
securityLogSchema.index({ destination: 1, state: 1, availableAt: 1, leaseUntil: 1 });
securityLogSchema.index({ createdAt: 1 });

/** System-only outbox. Never expose this model through user CRUD or apply user retention. */
export function createSecurityLogModel(mongoose: Mongoose): Model<SecurityLogEntry> {
  return (
    mongoose.models.SecurityLogOutbox ||
    mongoose.model<SecurityLogEntry>('SecurityLogOutbox', securityLogSchema)
  );
}

export function createSecurityLogStore(model: Model<SecurityLogEntry>) {
  return {
    async enqueue(id: string, destination: string, record: SecurityLogRecord) {
      await model.updateOne(
        { _id: id },
        { $setOnInsert: { destination, record } },
        { upsert: true, runValidators: true, writeConcern: { w: 'majority' } },
      );
    },
    async claim(destination: string, owner: string, now = new Date()) {
      return model
        .findOneAndUpdate(
          {
            destination,
            state: { $in: ['pending', 'leased'] },
            availableAt: { $lte: now },
            leaseUntil: { $lte: now },
          },
          {
            $set: { state: 'leased', leaseOwner: owner, leaseUntil: new Date(+now + 120_000) },
            $inc: { attempts: 1 },
          },
          { new: true, sort: { availableAt: 1, _id: 1 } },
        )
        .lean();
    },
    async acknowledge(id: string, owner: string) {
      await model.deleteOne({ _id: id, state: 'leased', leaseOwner: owner });
    },
    async release(id: string, owner: string, availableAt: Date, failureCode: string, dead = false) {
      await model.updateOne(
        { _id: id, state: 'leased', leaseOwner: owner },
        {
          $set: {
            state: dead ? 'dead' : 'pending',
            availableAt,
            failureCode,
            leaseUntil: new Date(0),
            leaseOwner: '',
          },
        },
      );
    },
    async replay(destination: string) {
      return model.updateMany(
        { destination, state: 'dead' },
        {
          $set: { state: 'pending', availableAt: new Date(), failureCode: '', attempts: 0 },
        },
      );
    },
    async stats() {
      const [pending, dead, oldest] = await Promise.all([
        model.countDocuments({ state: { $ne: 'dead' } }),
        model.countDocuments({ state: 'dead' }),
        model
          .findOne({ state: { $ne: 'dead' } })
          .sort({ createdAt: 1 })
          .select('createdAt')
          .lean(),
      ]);
      return {
        pending,
        dead,
        oldestAgeSeconds: oldest ? Math.max(0, (Date.now() - +oldest.createdAt) / 1000) : 0,
      };
    },
  };
}

export type SecurityLogStore = ReturnType<typeof createSecurityLogStore>;
