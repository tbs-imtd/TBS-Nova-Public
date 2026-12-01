import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import sourcemaps from 'rollup-plugin-sourcemaps';
import alias from '@rollup/plugin-alias';
import json from '@rollup/plugin-json';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'path';

export default {
  input: 'src/service-api.ts',
  output: {
    dir: '.build-service',
    format: 'cjs',
    sourcemap: true,
    preserveModules: true,
    preserveModulesRoot: path.resolve(__dirname),
  },
  plugins: [
    {
      name: 'copy-matplotlib-runtime',
      async writeBundle() {
        await mkdir('.build-service/src', { recursive: true });
        await copyFile('src/matplotlib.py', '.build-service/src/matplotlib.py');
      },
    },
    json(),
    alias({
      entries: [{ find: '@', replacement: path.resolve(__dirname, 'src') }],
    }),
    resolve({
      preferBuiltins: true,
      extensions: ['.ts', '.js'],
    }),
    commonjs(),
    typescript({
      tsconfig: './tsconfig.esm.json',
      include: [
        'src/**/*.ts',
        '../shared/telemetry-core.ts',
        '../packages/code/src/protocol.ts',
        '../packages/code/src/identity.ts',
      ],
      sourceMap: true,
      declaration: false,
      declarationMap: false,
      outDir: undefined,
    }),
    sourcemaps(),
  ],
  external: [],
};
