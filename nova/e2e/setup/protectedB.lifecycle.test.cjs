const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');

function loadHelper(rejectOperation) {
  const filename = path.join(__dirname, 'protectedB.ts');
  let closed = false;
  let closeCount = 0;
  const operation = () =>
    new Promise((resolve, reject) => {
      queueMicrotask(() => {
        if (closed) {
          reject(new Error('Connection closed before operation'));
        } else if (rejectOperation) {
          reject(new Error('Synthetic database rejection'));
        } else {
          resolve({ policies: {} });
        }
      });
    });
  const helper = new Module(filename, module);
  helper.filename = filename;
  helper.paths = Module._nodeModulePaths(__dirname);
  const originalRequire = helper.require.bind(helper);
  // Isolate external database operations and module initialization. Execute the
  // real helper so finally/await ordering and rejection cleanup remain observable.
  helper.require = (id) => {
    if (id === '@librechat/backend/db/connect') {
      return {
        connectDb: async () => ({
          connection: {
            close: async () => {
              closed = true;
              closeCount += 1;
            },
          },
        }),
      };
    }
    if (id === '../../api/server/services/ProtectedBService') {
      return {
        getClassificationPoliciesConfig: operation,
        upsertClassificationPoliciesConfig: operation,
      };
    }
    if (id === 'module-alias') {
      return () => {};
    }
    if (id === '../../client/src/constants/agents') {
      return { AGENT_IDS: { PROTECTED_B_DEFAULT: 'synthetic-agent' } };
    }
    if (id === '@librechat/backend/models' || id === '../../api/models/Agent') {
      return {};
    }
    return originalRequire(id);
  };
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  helper._compile(compiled.outputText, filename);
  return { helper: helper.exports, closeCount: () => closeCount };
}

for (const operation of ['read', 'write']) {
  for (const rejected of [false, true]) {
    test(`${operation} policy finishes before close and cleans up on ${rejected ? 'failure' : 'success'}`, async () => {
      const { helper, closeCount } = loadHelper(rejected);
      const result =
        operation === 'read'
          ? helper.getProtectedBSettings(undefined)
          : helper.updateProtectedBSettings(undefined, {});
      if (rejected) {
        await assert.rejects(result, /Synthetic database rejection/);
      } else {
        assert.deepEqual(await result, { policies: {} });
      }
      assert.equal(closeCount(), 1);
    });
  }
}
