const fs = require('fs');
const net = require('net');
const tls = require('tls');
const path = require('path');

// One Ethernet packet carries about 1,400 bytes of TLS; a larger ClientHello is split in two.
const SINGLE_PACKET_BYTES = 1200;
const [opensslMajor, opensslMinor] = process.versions.openssl.split('.').map(Number);
const hybridKeyShareIsDefault = opensslMajor > 3 || (opensslMajor === 3 && opensslMinor >= 5);
const describeWithHybridDefault = hybridKeyShareIsDefault ? describe : describe.skip;

/** Size of the first flight a client sends to a peer that never answers. */
async function clientHelloBytes(connect) {
  let resolveBytes;
  const received = new Promise((resolve) => {
    resolveBytes = resolve;
  });
  const server = net.createServer((socket) => {
    let bytes = 0;
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      bytes += chunk.length;
    });
    // The ClientHello arrives at once on loopback; wait briefly so a split one is counted whole.
    setTimeout(() => {
      socket.destroy();
      resolveBytes(bytes);
    }, 200);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await connect(server.address().port);
    return await received;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function connectWithTls(port) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host: '127.0.0.1', port, servername: 'nova-tls-test.invalid' });
    socket.on('error', () => {});
    socket.on('close', resolve);
  });
}

function connectWithFetch(port) {
  return fetch(`https://127.0.0.1:${port}/`).catch(() => {});
}

/** Every server process the package scripts can start, so a new entry point is not missed. */
function serverEntryPoints() {
  const { scripts } = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8'),
  );
  const entries = new Set();
  for (const script of Object.values(scripts)) {
    for (const [, file] of script.matchAll(/\bapi\/server\/(\w+\.js)\b/g)) {
      entries.add(file);
    }
  }
  return [...entries].sort();
}

describe('server entry points', () => {
  it('finds the API, its clustered variant and the Command Center worker', () => {
    expect(serverEntryPoints()).toEqual(
      expect.arrayContaining(['commandCenterWorker.js', 'experimental.js', 'index.js']),
    );
  });

  it.each(serverEntryPoints())(
    '%s sets the key exchange groups right after its environment, before any other module',
    (file) => {
      const requires = fs
        .readFileSync(path.join(__dirname, file), 'utf8')
        .split(/\r?\n/)
        .filter((line) => /\brequire\(/.test(line));

      expect(requires[0]).toBe("require('dotenv').config();");
      expect(requires[1]).toBe("require('./outboundTls');");
    },
  );
});

describe('outbound TLS key exchange', () => {
  const original = tls.DEFAULT_ECDH_CURVE;
  const configured = process.env.OUTBOUND_TLS_GROUPS;

  beforeEach(() => {
    delete process.env.OUTBOUND_TLS_GROUPS;
  });

  afterEach(() => {
    tls.DEFAULT_ECDH_CURVE = original;
    if (configured === undefined) {
      delete process.env.OUTBOUND_TLS_GROUPS;
    } else {
      process.env.OUTBOUND_TLS_GROUPS = configured;
    }
    jest.resetModules();
  });

  it('keeps the ClientHello of TLS sockets and fetch within one packet by default', async () => {
    require('./outboundTls');

    // A client that sent nothing would also be "small": require a real ClientHello.
    for (const connect of [connectWithTls, connectWithFetch]) {
      const bytes = await clientHelloBytes(connect);
      expect(bytes).toBeGreaterThan(100);
      expect(bytes).toBeLessThan(SINGLE_PACKET_BYTES);
    }
  });

  it('offers only classical groups and leaves protocol versions and cipher suites alone', () => {
    const { DEFAULT_MIN_VERSION, DEFAULT_MAX_VERSION, DEFAULT_CIPHERS } = tls;

    const { DEFAULT_OUTBOUND_TLS_GROUPS } = require('./outboundTls');

    expect(tls.DEFAULT_ECDH_CURVE).toBe(DEFAULT_OUTBOUND_TLS_GROUPS);
    expect(DEFAULT_OUTBOUND_TLS_GROUPS.split(':')).toEqual(['X25519', 'prime256v1', 'secp384r1']);
    expect(tls.DEFAULT_MIN_VERSION).toBe(DEFAULT_MIN_VERSION);
    expect(tls.DEFAULT_MAX_VERSION).toBe(DEFAULT_MAX_VERSION);
    expect(tls.DEFAULT_CIPHERS).toBe(DEFAULT_CIPHERS);
  });

  it('follows OUTBOUND_TLS_GROUPS, and treats an empty value as unset', () => {
    process.env.OUTBOUND_TLS_GROUPS = ' prime256v1 ';
    require('./outboundTls');
    expect(tls.DEFAULT_ECDH_CURVE).toBe('prime256v1');

    jest.resetModules();
    process.env.OUTBOUND_TLS_GROUPS = '';
    const { DEFAULT_OUTBOUND_TLS_GROUPS } = require('./outboundTls');
    expect(tls.DEFAULT_ECDH_CURVE).toBe(DEFAULT_OUTBOUND_TLS_GROUPS);
  });

  it.each(['bogus', 'X25519:bogus', 'X25519;prime256v1', 'X25519:', '*X25519'])(
    'stops startup on the unusable value %s without changing the TLS default',
    (value) => {
      process.env.OUTBOUND_TLS_GROUPS = value;

      expect(() => require('./outboundTls')).toThrow(/^Invalid OUTBOUND_TLS_GROUPS/);
      expect(tls.DEFAULT_ECDH_CURVE).toBe(original);
    },
  );

  describeWithHybridDefault('on a runtime whose default includes the hybrid key share', () => {
    it('restores the larger ClientHello with "auto", which is what the default prevents', async () => {
      process.env.OUTBOUND_TLS_GROUPS = 'auto';
      require('./outboundTls');

      expect(tls.DEFAULT_ECDH_CURVE).toBe('auto');
      expect(await clientHelloBytes(connectWithTls)).toBeGreaterThan(SINGLE_PACKET_BYTES);
    });
  });
});
