const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

test('recognizes runtime workspace peers without hiding unrelated unused dependencies', () => {
  assert.ok(process.env.DEPCHECK_BIN, 'Set DEPCHECK_BIN to the installed depcheck executable');
  const temporaryRoot = path.resolve(tmpdir());
  const directory = mkdtempSync(path.join(temporaryRoot, 'nova-admin-package-usage-'));
  const write = (file, value) => {
    const destination = path.join(directory, file);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, value);
  };
  try {
    write(
      'package.json',
      JSON.stringify({ name: 'fixture-root', workspaces: ['api', 'packages/*'] }),
    );
    write(
      'api/package.json',
      JSON.stringify({
        name: 'fixture-backend',
        dependencies: {
          '@librechat/api': '*',
          marked: '*',
          'sanitize-html': '*',
          'genuinely-unused': '*',
          'unrelated-peer': '*',
        },
        devDependencies: { '@fixture/dev-only': '*' },
      }),
    );
    write('api/index.js', "require('@librechat/api');\n");
    write(
      'packages/api/package.json',
      JSON.stringify({
        name: '@librechat/api',
        peerDependencies: { marked: '*', 'sanitize-html': '*' },
      }),
    );
    write('packages/api/index.js', "require('marked');\nrequire('sanitize-html');\n");
    write(
      'packages/dev-only/package.json',
      JSON.stringify({ name: '@fixture/dev-only', peerDependencies: { 'unrelated-peer': '*' } }),
    );
    write('config/placeholder', '');
    copyFileSync(
      path.join(__dirname, 'check-unused-packages.js'),
      path.join(directory, 'config/check-unused-packages.js'),
    );
    const result = spawnSync(
      process.execPath,
      [path.join(directory, 'config/check-unused-packages.js')],
      {
        encoding: 'utf8',
        env: process.env,
      },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      'API `api/package.json`': ['genuinely-unused', 'unrelated-peer'],
    });
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), temporaryRoot);
    assert.ok(path.basename(directory).startsWith('nova-admin-package-usage-'));
    rmSync(directory, { recursive: true, force: true });
  }
});
