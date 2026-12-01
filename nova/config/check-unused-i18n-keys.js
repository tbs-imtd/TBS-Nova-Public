const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const translationPath = path.join(rootDir, 'client/src/locales/en/translation.json');
const sourceRoots = [
  'client/src',
  'api',
  'packages/api/src',
  'packages/client/src',
  'packages/data-provider/src',
  'packages/data-schemas/src',
].map((sourceRoot) => path.join(rootDir, sourceRoot));

const sourceExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const ignoredPathParts = new Set(['node_modules', 'dist', 'build', 'coverage']);
// Start at the key itself so another template's closing backtick cannot consume its opening.
const templateKeyPattern = /`(com_[^`\r\n]*)`/g;

function parseArgs(argv) {
  return argv.reduce(
    (options, arg, index, args) => {
      if (arg === '--changed-only') {
        return { ...options, changedOnly: true };
      }

      if (arg === '--base-ref') {
        return { ...options, baseRef: args[index + 1] };
      }

      return options;
    },
    { changedOnly: false, baseRef: '' },
  );
}

function walkFiles(currentPath, files = []) {
  if (!fs.existsSync(currentPath)) {
    return files;
  }

  const entries = fs.readdirSync(currentPath, { withFileTypes: true });
  for (const entry of entries) {
    if (ignoredPathParts.has(entry.name)) {
      continue;
    }

    const entryPath = path.join(currentPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(entryPath, files);
      continue;
    }

    if (sourceExtensions.has(path.extname(entry.name))) {
      files.push(entryPath);
    }
  }

  return files;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function templateToRegex(templateValue) {
  const expressionPattern = /\$\{[^}]+\}/g;
  const escaped = templateValue.split(expressionPattern).map(escapeRegex).join('[a-zA-Z0-9_]+');
  return new RegExp(`^${escaped}$`);
}

function collectSourceUsage(files) {
  return files.reduce(
    (usage, filePath) => {
      const contents = fs.readFileSync(filePath, 'utf8');
      usage.contents.push(contents);

      for (const match of contents.matchAll(templateKeyPattern)) {
        if (match[1].includes('${')) {
          usage.dynamicKeyPatterns.push(templateToRegex(match[1]));
        }
      }

      return usage;
    },
    { contents: [], dynamicKeyPatterns: [] },
  );
}

function isKeyUsed(key, usage) {
  return (
    usage.contents.some((contents) => contents.includes(key)) ||
    usage.dynamicKeyPatterns.some((pattern) => pattern.test(key))
  );
}

function readBaseTranslations(baseRef) {
  if (!baseRef) {
    return null;
  }

  try {
    const baseContent = execFileSync(
      'git',
      ['show', `${baseRef}:client/src/locales/en/translation.json`],
      {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );

    return JSON.parse(baseContent);
  } catch {
    return null;
  }
}

function getKeysToCheck(translations, options) {
  if (!options.changedOnly) {
    return Object.keys(translations);
  }

  const baseTranslations = readBaseTranslations(options.baseRef);
  if (!baseTranslations) {
    return [];
  }

  return Object.keys(translations).filter((key) => translations[key] !== baseTranslations[key]);
}

function main() {
  const options = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(translationPath)) {
    console.error(`Translation file not found: ${translationPath}`);
    process.exit(1);
  }

  const translations = JSON.parse(fs.readFileSync(translationPath, 'utf8'));
  const keysToCheck = getKeysToCheck(translations, options);
  const usage = collectSourceUsage(sourceRoots.flatMap((sourceRoot) => walkFiles(sourceRoot)));
  const unusedKeys = keysToCheck.filter((key) => !isKeyUsed(key, usage));

  console.log(JSON.stringify(unusedKeys, null, 2));

  if (unusedKeys.length > 0) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = { collectSourceUsage, isKeyUsed };
