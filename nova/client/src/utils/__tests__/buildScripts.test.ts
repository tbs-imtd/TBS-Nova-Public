import fs from 'node:fs';
import path from 'node:path';

interface ClientPackage {
  scripts: Record<string, string>;
}

const clientPackage = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8'),
) as ClientPackage;

describe('client production build scripts', () => {
  test.each(['build', 'build:file', 'build:ci', 'b:build'])(
    '%s copies local runtime assets after Vite emits dist',
    (scriptName) => {
      expect(clientPackage.scripts[scriptName]).toMatch(/vite build.*&& .*post-build/);
    },
  );
});
