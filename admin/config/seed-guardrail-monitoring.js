/** Local-only, repeatable sample history. Never changes real accounts or their events. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { MongoClient, ObjectId } = require('mongodb');
const dotenv = require('dotenv');

const namespace = 'nova-guardrails-local-samples-v1';
const userCount = 32;
const historyDays = 90;
const rules = ['jailbreak', 'violence', 'harmful_assistance', 'hate', 'self_harm', 'sexual'];

function digest(key) {
  return createHash('sha256').update(`${namespace}:${key}`).digest('hex');
}

function eventId(key) {
  const bytes = Buffer.from(digest(key).slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function seedGuardrailMonitoring({ uri, tenantId, remove = false, now = new Date() }) {
  const target = new URL(uri);
  if (
    target.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  ) {
    throw new Error(
      'Sample data requires an explicit loopback MongoDB connection. / Les données exemples nécessitent une connexion MongoDB locale explicite.',
    );
  }
  if (!tenantId || tenantId === '__SYSTEM__') {
    throw new Error(
      'Configure the local GUARDRAILS_TENANT_ID before seeding sample data. / Configurez GUARDRAILS_TENANT_ID localement avant de créer les données exemples.',
    );
  }
  const client = await MongoClient.connect(uri, { serverSelectionTimeoutMS: 3000 });
  try {
    const db = client.db();
    const users = db.collection('users');
    const blocks = db.collection('guardrail_blocks');
    const ids = Array.from(
      { length: userCount },
      (_, index) => new ObjectId(digest(`user:${index}`).slice(0, 24)),
    );
    const samples = ids.map((_id, index) => ({
      _id,
      tenantId,
      name: `Sample User / Utilisateur exemple ${String(index + 1).padStart(2, '0')}`,
      email: `guardrails-sample-${index + 1}@example.invalid`,
    }));
    // A conflicting identity must never become a sample or be removed by sample cleanup.
    const existing = await users
      .find(
        {
          $or: [
            { _id: { $in: ids } },
            { tenantId, email: { $in: samples.map((user) => user.email) } },
          ],
        },
        { projection: { email: 1, tenantId: 1, role: 1, provider: 1 } },
      )
      .toArray();
    const hasCredential = await users.findOne(
      { _id: { $in: ids }, password: { $exists: true } },
      { projection: { _id: 1 } },
    );
    const expected = new Map(samples.map((user) => [user._id.toHexString(), user.email]));
    if (
      hasCredential ||
      existing.some(
        (user) =>
          user.tenantId !== tenantId ||
          user.email !== expected.get(user._id.toHexString()) ||
          user.role !== 'USER' ||
          user.provider !== 'local',
      )
    ) {
      throw new Error(
        'A sample identifier conflicts with an existing account. No data changed. / Un identifiant exemple entre en conflit avec un compte existant. Aucune donnée modifiée.',
      );
    }
    await blocks.deleteMany({ tenantId, userId: { $in: ids.map((id) => id.toHexString()) } });
    if (remove) {
      await users.deleteMany({
        _id: { $in: ids },
        tenantId,
        email: { $in: samples.map((user) => user.email) },
      });
      return { users: 0, events: 0, historyDays };
    }
    await users.bulkWrite(
      samples.map((user) => ({
        updateOne: {
          filter: { _id: user._id, tenantId },
          // No password: sample identities cannot sign in.
          update: {
            $setOnInsert: {
              ...user,
              provider: 'local',
              role: 'USER',
              emailVerified: false,
              createdAt: now,
              updatedAt: now,
            },
          },
          upsert: true,
        },
      })),
    );
    const events = [];
    for (let day = 0; day < historyDays; day++) {
      const date = new Date(now);
      date.setUTCDate(date.getUTCDate() - day);
      const weekday = date.getUTCDay();
      const count = weekday === 0 || weekday === 6 ? 4 + (day % 4) : 12 + ((day * 11) % 19);
      for (let index = 0; index < count; index++) {
        const occurredAt = new Date(date);
        occurredAt.setUTCHours(8 + (index % 9), (index * 7) % 60, 0, 0);
        if (occurredAt > now) occurredAt.setTime(now.getTime() - index * 60000);
        const userIndex = index % 3 === 0 ? index % 4 : (day * 7 + index * 3) % userCount;
        const rule = rules[(day + index) % rules.length];
        events.push({
          tenantId,
          userId: ids[userIndex].toHexString(),
          eventId: eventId(`event:${day}:${index}`),
          occurredAt,
          rules: index % 5 === 0 ? [rule, rules[(day + index + 1) % rules.length]] : [rule],
        });
      }
    }
    await blocks.insertMany(events);
    return { users: userCount, events: events.length, historyDays };
  } finally {
    await client.close();
  }
}

async function runSeedCommand({
  envFile,
  remove = false,
  log = console.log,
  error = console.error,
}) {
  try {
    const env = dotenv.parse(fs.readFileSync(envFile));
    const result = await seedGuardrailMonitoring({
      uri: env.MONGO_URI,
      tenantId: env.GUARDRAILS_TENANT_ID,
      remove,
    });
    log(
      remove
        ? 'Removed local guardrail sample users and events. / Utilisateurs et événements exemples locaux supprimés.'
        : `Seeded ${result.events} content-free sample events over ${result.historyDays} days for ${result.users} sample users. / Création de ${result.events} événements exemples sans contenu sur ${result.historyDays} jours pour ${result.users} utilisateurs exemples.`,
    );
    return 0;
  } catch {
    // Connection errors can contain credentials; keep setup failures content-free.
    error(
      'Local guardrail sample setup failed. Check the local MongoDB URI, tenant setting and sample identity conflicts. / La configuration des données exemples locales a échoué. Vérifiez l’URI MongoDB locale, le paramètre de locataire et les conflits d’identifiants exemples.',
    );
    return 1;
  }
}

if (require.main === module) {
  runSeedCommand({
    envFile: path.resolve(__dirname, '../.env'),
    remove: process.argv.includes('--remove'),
  }).then((code) => {
    process.exitCode = code;
  });
}

module.exports = { seedGuardrailMonitoring, runSeedCommand };
