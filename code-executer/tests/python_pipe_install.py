"""Exercise the runtime installer in disposable stdlib fixtures."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch
import runpy

ROOT = Path(__file__).resolve().parents[1]
INSTALLER = ROOT / 'docker/python-runtime/install.py'


class PipeRuntimeInstallerTests(TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for name in ('asyncio', 'multiprocessing'):
            (self.root / name / '__pycache__').mkdir(parents=True)
        self.asyncio = self.root / 'asyncio/selector_events.py'
        self.connection = self.root / 'multiprocessing/connection.py'
        self.asyncio.write_text('        self._ssock, self._csock = socket.socketpair()\n')
        self.connection.write_text('''        if duplex:
            s1, s2 = socket.socketpair()
            s1.setblocking(True)
            s2.setblocking(True)
            c1 = Connection(s1.detach())
            c2 = Connection(s2.detach())''')

    def install(self):
        with patch('sysconfig.get_path', return_value=str(self.root)):
            runpy.run_path(str(INSTALLER))

    def test_copied_runtime_is_patched_idempotently_and_invalidates_bytecode(self):
        cached = self.root / 'asyncio/__pycache__/selector_events.test.pyc'
        cached.write_bytes(b'stale')
        self.install()
        self.assertFalse(cached.exists())
        self.assertIn('wakeup_pipe()', self.asyncio.read_text())
        self.assertIn('return duplex_pipe()', self.connection.read_text())
        self.assertEqual((self.root / '.sandbox-pipe-runtime-v1').read_text(), '1\n')
        contents = self.asyncio.read_text(), self.connection.read_text()
        self.install()
        self.assertEqual(contents, (self.asyncio.read_text(), self.connection.read_text()))
        for name in ('_sandbox_pipe.py', '_sandbox_multiprocessing.py'):
            self.assertEqual((self.root / name).read_bytes(), (INSTALLER.parent / name).read_bytes())

    def test_unknown_layout_fails_before_any_runtime_edit_or_marker(self):
        original = self.asyncio.read_text()
        self.connection.write_text('unsupported layout')
        with self.assertRaisesRegex(RuntimeError, 'unsupported Python runtime layout'):
            self.install()
        self.assertEqual(self.asyncio.read_text(), original)
        self.assertFalse((self.root / '.sandbox-pipe-runtime-v1').exists())
        self.assertFalse((self.root / '_sandbox_pipe.py').exists())

    def test_prebuilt_and_source_paths_share_the_installer(self):
        script = (ROOT / 'docker/package-init.sh').read_text()
        branch = script.index('if [ -n "$PYTHON_PREBUILT_ROOT" ]; then')
        source_end = script.index('    rm -rf /tmp/Python-${PYTHON_VERSION}*\nfi', branch)
        install = script.index('"${PKG_DEST}/bin/python3" "${SCRIPT_DIR}/python-runtime/install.py"')
        self.assertGreater(install, source_end)
        self.assertIn('test -f "${PKG_DEST}/lib/${PYTHON_ALIAS}/.sandbox-pipe-runtime-v1"', script[install:])


if __name__ == '__main__':
    main()
