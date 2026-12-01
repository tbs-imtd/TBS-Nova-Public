const tls = require('tls');

/**
 * OpenSSL 3.5, which Node bundles from 24.5, offers a hybrid post-quantum key share
 * (X25519MLKEM768) by default. Its TLS ClientHello is about 1,600 bytes, more than one network
 * packet, and some network paths (for example private
 * endpoints) close a share of those handshakes before they complete. Provider calls are not
 * retried, so each failure reaches a user as an unavailable request.
 *
 * Offer the classical groups that were the default before OpenSSL 3.5. Node reads this value
 * whenever it creates a TLS context, so it covers every later connection of the process,
 * including `fetch`. Protocol versions, cipher suites, and certificate and host name
 * verification are unchanged.
 */
const DEFAULT_OUTBOUND_TLS_GROUPS = 'X25519:prime256v1:secp384r1';

/** OpenSSL group names, colon separated. `auto` restores the runtime's own default groups. */
const GROUP_LIST = /^[A-Za-z0-9_-]+(:[A-Za-z0-9_-]+)*$/;

/**
 * The groups to offer: `OUTBOUND_TLS_GROUPS` when set, so the network path's behaviour can be
 * followed by configuration alone. A value the runtime cannot use stops startup, naming the
 * setting; otherwise every TLS connection of the process would fail later instead.
 */
function resolveOutboundTlsGroups(configured = process.env.OUTBOUND_TLS_GROUPS) {
  const groups = configured?.trim() || DEFAULT_OUTBOUND_TLS_GROUPS;
  try {
    if (!GROUP_LIST.test(groups)) {
      throw new Error();
    }
    tls.createSecureContext({ ecdhCurve: groups });
  } catch {
    throw new Error(
      'Invalid OUTBOUND_TLS_GROUPS: use OpenSSL group names separated by colons, or "auto"',
    );
  }
  return groups;
}

tls.DEFAULT_ECDH_CURVE = resolveOutboundTlsGroups();

module.exports = { DEFAULT_OUTBOUND_TLS_GROUPS, resolveOutboundTlsGroups };
