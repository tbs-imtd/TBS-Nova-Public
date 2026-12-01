import resolve from '@rollup/plugin-node-resolve';
import pkg from './package.json';
import rootPkg from '../../package.json';
import typescript from 'rollup-plugin-typescript2';
import peerDepsExternal from 'rollup-plugin-peer-deps-external';
import commonjs from '@rollup/plugin-commonjs';
import replace from '@rollup/plugin-replace';

const external = [
  ...Object.keys(pkg.dependencies || {}),
  ...Object.keys(pkg.devDependencies || {}),
  ...Object.keys(pkg.peerDependencies || {}),
  'react',
  'react-dom',
];

const plugins = [
  peerDepsExternal(),
  resolve({
    extensions: ['.mjs', '.js', '.json', '.node', '.ts', '.tsx'],
  }),
  // NOTE: `__LIBRECHAT_VERSION__` is only ever used inside a string literal
  // (e.g. `VERSION = '__LIBRECHAT_VERSION__'` in `src/config.ts`), so substring
  // replacement produces valid JS without needing `JSON.stringify`. Do not
  // repurpose this token as a bare identifier without switching to a quoted
  // replacement value.
  replace({
    preventAssignment: true,
    values: {
      __IS_DEV__: process.env.NODE_ENV === 'development',
      __LIBRECHAT_VERSION__: rootPkg.version,
    },
  }),
  commonjs({
    transformMixedEsModules: true,
  }),
  typescript({
    tsconfig: './tsconfig.build.json',
    clean: true,
    useTsconfigDeclarationDir: false,
    tsconfigOverride: {
      compilerOptions: {
        declaration: false,
        declarationMap: false,
        noEmit: false,
        outDir: './dist',
        rootDir: './src',
        sourceMap: true,
      },
    },
  }),
];

export default {
  input: {
    index: 'src/index.ts',
    'react-query/index': 'src/react-query/index.ts',
  },
  output: [
    {
      dir: 'dist',
      format: 'cjs',
      sourcemap: true,
      exports: 'named',
      entryFileNames: '[name].js',
    },
    {
      dir: 'dist',
      format: 'esm',
      sourcemap: true,
      exports: 'named',
      entryFileNames: '[name].es.js',
    },
  ],
  external,
  preserveSymlinks: true,
  plugins,
};
