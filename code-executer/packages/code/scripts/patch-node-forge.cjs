const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const originalHash =
  'fd4740238145ec26470eb3f06a627c72039538ce1307dbdce40521f94dfd0a50';
const before = 'obj.value.length !== 2) {';
// Backport digitalbazaar/forge PR #1152 for CVE-2026-85393. Keep package identity.
const after =
  "obj.value.length !== 2 ||\n            obj.value[0].value.length !== (('parameters' in capture) ? 2 : 1)) {";
function patch(source) {
  if (source.includes(after)) {
    const restored = source.replace(after, before);
    if (createHash('sha256').update(restored).digest('hex') === originalHash)
      return source;
  }
  if (createHash('sha256').update(source).digest('hex') !== originalHash) {
    throw new Error(
      'Unreviewed node-forge RSA layout; review the security backport',
    );
  }
  return source.replace(before, after);
}
if (require.main === module) {
  const file = require.resolve('node-forge/lib/rsa.js');
  const source = readFileSync(file, 'utf8');
  const updated = patch(source);
  if (updated !== source) writeFileSync(file, updated);
}
module.exports = { patch };
