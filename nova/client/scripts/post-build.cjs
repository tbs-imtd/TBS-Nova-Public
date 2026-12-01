const fs = require('fs-extra');
const crypto = require('crypto');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const client = path.resolve(__dirname, '..');

const runtimeAssets = [
  {
    source: 'node_modules/jszip/dist/jszip.min.js',
    destination: 'artifact-runtime/vendor/jszip/3.10.1/jszip.min.js',
    sha384:
      'fa66d5d88635664fd7d69fe75a5946c9225250df2e32cfa0500375d0eafde54047d1fa63e867ca80f9a00b911789e5c6',
  },
  {
    source: 'node_modules/docx-preview/dist/docx-preview.min.js',
    destination: 'artifact-runtime/vendor/docx-preview/0.3.7/docx-preview.min.js',
    sha384:
      '170f9933632dbf109ef3aeee473658e46b463fe82cd0d2efae5252efaf11656b8a84e1cc3781659f78b780cb75352c90',
  },
  {
    source: require.resolve('mermaid/dist/mermaid.min.js', { paths: [client] }),
    destination: 'artifact-runtime/vendor/mermaid/11.17.2/mermaid.min.js',
  },
  {
    source: 'node_modules/dompurify/dist/purify.min.js',
    destination: 'artifact-runtime/vendor/dompurify/3.4.12/purify.min.js',
  },
];

async function copyRuntimeAssets() {
  for (const asset of runtimeAssets) {
    const source = path.resolve(root, asset.source);
    if (asset.sha384) {
      const digest = crypto
        .createHash('sha384')
        .update(await fs.readFile(source))
        .digest('hex');
      if (digest !== asset.sha384) {
        throw new Error(`Integrity check failed for ${asset.source}`);
      }
    }
    await fs.copy(source, path.join(client, 'dist', asset.destination));
  }
  await fs.copy(
    path.join(root, 'node_modules', 'monaco-editor', 'min', 'vs'),
    path.join(client, 'dist', 'artifact-runtime', 'vendor', 'monaco-editor', '0.56.0', 'min', 'vs'),
  );
  await fs.copy(
    path.join(client, 'public', 'artifact-runtime'),
    path.join(client, 'dist', 'artifact-runtime'),
  );
  const runtimeSource = await fs.readFile(
    path.join(client, 'public', 'artifact-runtime', 'mermaid-runtime.js'),
  );
  const runtimeHash = crypto.createHash('sha256').update(runtimeSource).digest('hex').slice(0, 12);
  const runtimeFileName = `mermaid-runtime.${runtimeHash}.js`;
  const runtimeAssetsDirectory = path.join(client, 'dist', 'artifact-runtime', 'assets');
  const existingRuntimeAssets = await fs.readdir(runtimeAssetsDirectory).catch(() => []);
  for (const existingAsset of existingRuntimeAssets) {
    if (/^mermaid-runtime\.[a-f0-9]+\.js$/.test(existingAsset)) {
      await fs.remove(path.join(runtimeAssetsDirectory, existingAsset));
    }
  }
  const runtimeOutput = path.join(runtimeAssetsDirectory, runtimeFileName);
  await fs.outputFile(runtimeOutput, runtimeSource);

  const rendererHtmlPath = path.join(client, 'dist', 'artifact-runtime', 'mermaid.html');
  const rendererHtml = await fs.readFile(rendererHtmlPath, 'utf8');
  await fs.writeFile(
    rendererHtmlPath,
    rendererHtml.replace(
      '/artifact-runtime/mermaid-runtime.js',
      `/artifact-runtime/assets/${runtimeFileName}`,
    ),
  );
  await fs.remove(path.join(client, 'dist', 'artifact-runtime', 'mermaid-runtime.js'));
}

async function postBuild() {
  try {
    await fs.copy('public/assets', 'dist/assets');
    await fs.copy('public/robots.txt', 'dist/robots.txt');
    await copyRuntimeAssets();
    console.log('✅ Static assets and local artifact runtime copied successfully.');
  } catch (err) {
    console.error('❌ Error copying files:', err);
    process.exit(1);
  }
}

postBuild();
