import { createHash } from 'crypto';
import logger from './config/winston';
import type {
  ClientSession,
  Document,
  FilterQuery,
  Model,
  Mongoose,
  Query,
  Schema,
} from 'mongoose';

export interface SecurityMutation {
  resourceType: string;
  resourceId?: string;
  action: 'ADD' | 'MODIFY' | 'REMOVE';
  changedFields: string[];
  reasonCode?: string;
  targetUserId?: string;
}
interface Snapshot {
  _id: { toString(): string };
  [key: string]: unknown;
}
type Observer = (event: SecurityMutation) => Promise<void>;
let observer: Observer | undefined;
export function configureSecurityMutationAudit(value?: Observer) {
  observer = value;
}

const auditedModels = new Set([
  'User',
  'Session',
  'Group',
  'Role',
  'AccessRole',
  'AclEntry',
  'SystemGrant',
  'AgentApiKey',
  'Conversation',
  'Message',
  'File',
  'Agent',
  'AgentCategory',
  'Assistant',
  'Action',
  'SharedLink',
  'Preset',
  'Project',
  'ChatProject',
  'Prompt',
  'PromptGroup',
  'Skill',
  'SkillFile',
  'MemoryEntry',
  'ConversationTag',
  'PluginAuth',
  'MCPServer',
  'Config',
  'ModelPolicy',
  'ModelBillingConfig',
  'FinOpsPolicy',
  'UsageLimitAdjustment',
  'Banner',
  'CommandCenterConfig',
  'CommandCenterAction',
  'CommandCenterPreference',
  'CommandCenterCredential',
  'SkillSyncCredential',
  'KnowledgeBaseDisplayName',
  'ModelMetadata',
]);
const installed = new WeakSet<Mongoose>();
const changes = new WeakMap<
  object,
  {
    id?: string;
    hashes: Map<string, string>;
    fields: string[];
    isNew?: boolean;
    many?: Map<string, Map<string, string>>;
  }
>();
const transactionEvents = new WeakMap<ClientSession, Array<() => Promise<void>>>();

async function publish(event: SecurityMutation, session?: ClientSession | null) {
  const send = async () => {
    try {
      await observer?.(event);
    } catch {
      /* The sink reports failures. */
    }
  };
  if (!session?.inTransaction()) return send();
  let events = transactionEvents.get(session);
  if (!events) {
    events = [];
    transactionEvents.set(session, events);
    const commit = session.commitTransaction.bind(session);
    const abort = session.abortTransaction.bind(session);
    session.commitTransaction = async (...args) => {
      const result = await commit(...args);
      const committed = events!.splice(0);
      for (const event of committed) await event();
      return result;
    };
    session.abortTransaction = async (...args) => {
      events!.length = 0;
      return abort(...args);
    };
  }
  events.push(send);
}

function hashes(value: { [key: string]: unknown } | null, fields: string[]) {
  const result = new Map<string, string>();
  for (const field of fields) {
    result.set(
      field,
      createHash('sha256')
        .update(JSON.stringify(value?.[field]) ?? 'undefined')
        .digest('hex'),
    );
  }
  return result;
}

/** Observe confirmed writes to business models. Neither values nor filters leave this hook. */
function mutationPlugin(schema: Schema) {
  const fields = [...new Set(Object.keys(schema.paths).map((key) => key.split('.')[0]))].filter(
    (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
  );

  async function capture(
    model: Model<Document>,
    filter: FilterQuery<Document>,
    session?: ClientSession | null,
  ) {
    const snapshots = new Map<string, Map<string, string>>();
    const cursor = model
      .find(filter)
      .session(session ?? null)
      .select(fields.map((field) => '+' + field).join(' '))
      .lean<Snapshot[]>()
      .cursor();
    try {
      for await (const doc of cursor) snapshots.set(doc._id.toString(), hashes(doc, fields));
    } finally {
      await cursor.close();
    }
    return snapshots;
  }

  async function publishChanges(
    model: Model<Document>,
    before: Map<string, Map<string, string>>,
    addedIds: string[],
    session?: ClientSession | null,
  ) {
    const ids = [...new Set([...before.keys(), ...addedIds])];
    for (let index = 0; index < ids.length; index += 100) {
      const chunk = ids.slice(index, index + 100);
      const after = await capture(model, { _id: { $in: chunk } }, session);
      for (const id of chunk) {
        const previous = before.get(id);
        const current = after.get(id);
        if (!previous && !current) continue;
        const changedFields =
          current && previous
            ? fields.filter((field) => current.get(field) !== previous.get(field))
            : [];
        if (previous && current && !changedFields.length) continue;
        let action: SecurityMutation['action'] = 'MODIFY';
        if (!previous) action = 'ADD';
        else if (!current) action = 'REMOVE';
        await publish(
          {
            resourceType: model.modelName,
            resourceId: id,
            targetUserId: model.modelName === 'User' ? id : undefined,
            action,
            changedFields,
          },
          session,
        );
      }
    }
  }

  function inspectionFailure() {
    logger.error('[SecurityLogs] Mutation inspection failed', {
      code: 'SECURITY_LOG_MUTATION_INSPECTION_FAILED',
    });
  }

  // bulkWrite does not execute query/save middleware. Preserve its result and session semantics.
  schema.on('init', (model: Model<Document>) => {
    if (!auditedModels.has(model.modelName)) return;
    const bulkWrite = model.bulkWrite.bind(model);
    model.bulkWrite = (async (operations, options) => {
      if (!observer) return bulkWrite(operations, options);
      const before = new Map<string, Map<string, string>>();
      try {
        for (const operation of operations) {
          let filter: FilterQuery<Document> | undefined;
          if ('updateOne' in operation) filter = operation.updateOne.filter;
          else if ('updateMany' in operation) filter = operation.updateMany.filter;
          else if ('replaceOne' in operation) filter = operation.replaceOne.filter;
          else if ('deleteOne' in operation) filter = operation.deleteOne.filter;
          else if ('deleteMany' in operation) filter = operation.deleteMany.filter;
          if (!filter) continue;
          for (const [id, values] of await capture(model, filter, options?.session)) {
            if (!before.has(id)) before.set(id, values);
          }
        }
      } catch {
        inspectionFailure();
      }
      let result: Awaited<ReturnType<typeof bulkWrite>>;
      try {
        result = await bulkWrite(operations, options);
      } catch (error) {
        // Unordered batches can commit some writes before reporting an error.
        if (error && typeof error === 'object' && 'result' in error && error.result) {
          const partial = error.result as Partial<Awaited<ReturnType<typeof bulkWrite>>>;
          try {
            await publishChanges(
              model,
              before,
              [
                ...Object.values(partial.insertedIds ?? {}),
                ...Object.values(partial.upsertedIds ?? {}),
              ].map(String),
              options?.session,
            );
          } catch {
            inspectionFailure();
          }
        }
        throw error;
      }
      try {
        if (
          result.insertedCount ||
          result.upsertedCount ||
          result.modifiedCount ||
          result.deletedCount
        ) {
          await publishChanges(
            model,
            before,
            [...Object.values(result.insertedIds), ...Object.values(result.upsertedIds)].map(
              String,
            ),
            options?.session,
          );
        }
      } catch {
        inspectionFailure();
      }
      return result;
    }) as typeof model.bulkWrite;
  });

  schema.pre('save', function () {
    const doc = this as Document;
    if (!observer || !auditedModels.has((doc.constructor as Model<Document>).modelName)) return;
    changes.set(doc, {
      isNew: doc.isNew,
      fields: doc.modifiedPaths().filter((field) => fields.includes(field)),
      hashes: new Map(),
    });
  });
  schema.post('save', async function (doc: Document) {
    const change = changes.get(doc);
    if (!change) return;
    changes.delete(doc);
    if (!change.isNew && !change.fields.length) return;
    await publish(
      {
        resourceType: (doc.constructor as Model<Document>).modelName,
        resourceId: String(doc._id),
        action: change.isNew ? 'ADD' : 'MODIFY',
        changedFields: change.fields,
      },
      doc.$session(),
    );
  });

  const operations = [
    'findOneAndUpdate',
    'updateOne',
    'replaceOne',
    'findOneAndReplace',
    'findOneAndDelete',
    'deleteOne',
    'updateMany',
    'deleteMany',
  ] as const;
  type MutationQuery = Query<unknown, Document>;
  for (const operation of operations) {
    schema.pre(operation, { query: true, document: false }, async function () {
      const query = this as MutationQuery;
      if (!observer || !auditedModels.has(query.model.modelName)) return;
      if (operation.endsWith('Many')) {
        try {
          changes.set(query, {
            hashes: new Map(),
            fields,
            many: await capture(query.model, query.getFilter(), query.getOptions().session),
          });
        } catch {
          inspectionFailure();
        }
        return;
      }
      let before: Snapshot | null;
      try {
        before = await query.model
          .findOne(query.getFilter())
          .session(query.getOptions().session ?? null)
          .select(fields.map((field) => '+' + field).join(' '))
          .lean<Snapshot | null>();
      } catch {
        logger.error('[SecurityLogs] Mutation inspection failed', {
          code: 'SECURITY_LOG_MUTATION_INSPECTION_FAILED',
        });
        return;
      }
      changes.set(query, { id: before?._id?.toString(), hashes: hashes(before, fields), fields });
    });
    schema.post(operation, { query: true, document: false }, async function (result: unknown) {
      const query = this as MutationQuery;
      const change = changes.get(query);
      if (!change) return;
      changes.delete(query);
      const deletion = operation.toLowerCase().includes('delete');
      if (!result && (deletion || !query.getOptions().upsert)) return;
      const counts = (result ?? {}) as {
        _id?: { toString(): string };
        modifiedCount?: number;
        deletedCount?: number;
        upsertedCount?: number;
        upsertedId?: { toString(): string };
      };
      if (operation.endsWith('Many')) {
        if (!(counts.modifiedCount || counts.deletedCount || counts.upsertedCount)) return;
        try {
          await publishChanges(
            query.model,
            change.many ?? new Map(),
            counts.upsertedId ? [counts.upsertedId.toString()] : [],
            query.getOptions().session,
          );
        } catch {
          inspectionFailure();
        }
        return;
      }
      if (deletion) {
        if (!change.id || counts.deletedCount === 0) return;
        await publish(
          {
            resourceType: query.model.modelName,
            resourceId: change.id,
            action: 'REMOVE',
            changedFields: [],
          },
          query.getOptions().session,
        );
        return;
      }
      if (counts.modifiedCount === 0 && !counts.upsertedCount) return;
      let after: Snapshot | null;
      try {
        const id = change.id ?? counts.upsertedId?.toString() ?? counts._id?.toString();
        after = await query.model
          .findOne(id ? { _id: id } : query.getFilter())
          .session(query.getOptions().session ?? null)
          .select(fields.map((field) => '+' + field).join(' '))
          .lean<Snapshot | null>();
      } catch {
        logger.error('[SecurityLogs] Mutation inspection failed', {
          code: 'SECURITY_LOG_MUTATION_INSPECTION_FAILED',
        });
        return;
      }
      if (!after) return;
      const current = hashes(after, fields);
      const changedFields = fields.filter(
        (field) => current.get(field) !== change.hashes.get(field),
      );
      if (change.id && !changedFields.length) return;
      await publish(
        {
          resourceType: query.model.modelName,
          resourceId: after._id.toString(),
          action: change.id ? 'MODIFY' : 'ADD',
          changedFields,
        },
        query.getOptions().session,
      );
    });
  }
  schema.post('insertMany', async function (docs: Document[]) {
    if (!observer) return;
    for (const doc of docs) {
      if (!auditedModels.has((doc.constructor as Model<Document>).modelName)) continue;
      await publish(
        {
          resourceType: (doc.constructor as Model<Document>).modelName,
          resourceId: String(doc._id),
          action: 'ADD',
          changedFields: [],
        },
        doc.$session(),
      );
    }
  });
}

export function installSecurityMutationAudit(mongoose: Mongoose) {
  if (installed.has(mongoose)) return;
  installed.add(mongoose);
  mongoose.plugin(mutationPlugin);
}
