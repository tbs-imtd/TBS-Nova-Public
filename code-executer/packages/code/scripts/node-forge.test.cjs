const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const forge = require('node-forge');
const { patch } = require('./patch-node-forge.cjs');
const pem = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const privateKey = forge.pki.privateKeyFromPem(pem.privateKey);
const publicKey = forge.pki.publicKeyFromPem(pem.publicKey);
const digest = () => forge.md.sha256.create().update('signed fixture');
test('the backport accepts ordinary RSA signatures', () => {
  assert.equal(
    publicKey.verify(digest().digest().getBytes(), privateKey.sign(digest())),
    true,
  );
});
for (const withNull of [true, false]) {
  test('rejects nested algorithm garbage, optional NULL=' + withNull, () => {
    const { asn1 } = forge;
    const value = (type, constructed, content) =>
      asn1.create(asn1.Class.UNIVERSAL, type, constructed, content);
    const algorithm = [
      value(
        asn1.Type.OID,
        false,
        asn1.oidToDer(forge.pki.oids.sha256).getBytes(),
      ),
    ];
    if (withNull) algorithm.push(value(asn1.Type.NULL, false, ''));
    algorithm.push(value(asn1.Type.OCTETSTRING, false, 'unconsumed garbage'));
    const info = value(asn1.Type.SEQUENCE, true, [
      value(asn1.Type.SEQUENCE, true, algorithm),
      value(asn1.Type.OCTETSTRING, false, digest().digest().getBytes()),
    ]);
    const signature = privateKey.sign(asn1.toDer(info).getBytes(), 'NONE');
    assert.throws(
      () => publicKey.verify(digest().digest().getBytes(), signature),
      /valid RSASSA-PKCS1/,
    );
  });
}
test('installation is idempotent and rejects unreviewed layouts', () => {
  const source = readFileSync(require.resolve('node-forge/lib/rsa.js'), 'utf8');
  assert.equal(patch(source), source);
  assert.throws(() => patch(source + '\n// changed'), /Unreviewed/);
});
