import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DEFAULT_SHARDS = 24;
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '..');
const apiDirectory = path.join(repositoryRoot, 'api');
const jestBin = path.join(repositoryRoot, 'node_modules', 'jest', 'bin', 'jest.js');
const extraArgs = process.argv.slice(2);

if (extraArgs.some((argument) => argument === '--shard' || argument.startsWith('--shard='))) {
  throw new Error('run-api-test-shards.mjs owns --shard; use API_TEST_SHARDS to change the count');
}

const shardCount = Number.parseInt(process.env.API_TEST_SHARDS ?? `${DEFAULT_SHARDS}`, 10);
if (!Number.isInteger(shardCount) || shardCount < 1) {
  throw new Error('API_TEST_SHARDS must be a positive integer');
}

const failures = [];
const startedAt = performance.now();

for (let shard = 1; shard <= shardCount; shard += 1) {
  const shardStartedAt = performance.now();
  process.stdout.write(`\nAPI Jest shard ${shard}/${shardCount}\n`);

  const result = spawnSync(
    process.execPath,
    [
      '--no-sparkplug',
      jestBin,
      '--ci',
      '--logHeapUsage',
      '--runInBand',
      `--shard=${shard}/${shardCount}`,
      ...extraArgs,
    ],
    {
      cwd: apiDirectory,
      env: { ...process.env, NODE_ENV: 'test' },
      stdio: 'inherit',
    },
  );

  const durationSeconds = ((performance.now() - shardStartedAt) / 1000).toFixed(2);
  if (result.status !== 0) {
    failures.push({ shard, status: result.status, signal: result.signal });
    process.stderr.write(
      `API Jest shard ${shard}/${shardCount} failed after ${durationSeconds}s` +
        ` (status ${result.status ?? 'none'}, signal ${result.signal ?? 'none'})\n`,
    );
  } else {
    process.stdout.write(`API Jest shard ${shard}/${shardCount} passed in ${durationSeconds}s\n`);
  }
}

const totalSeconds = ((performance.now() - startedAt) / 1000).toFixed(2);
if (failures.length > 0) {
  process.stderr.write(
    `\nAPI Jest completed ${shardCount} fresh-process shards in ${totalSeconds}s; ` +
      `${failures.length} failed: ${failures.map(({ shard }) => shard).join(', ')}\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `\nAPI Jest completed ${shardCount} fresh-process shards successfully in ${totalSeconds}s\n`,
  );
}
