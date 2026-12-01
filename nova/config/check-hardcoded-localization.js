const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const repoRoot = path.resolve(__dirname, '..');
const targetDirectories = ['client/src', 'packages/client/src'];
const allowedDirectoryFragments = [
  `${path.sep}locales${path.sep}`,
  `${path.sep}content${path.sep}faq${path.sep}`,
  `${path.sep}content${path.sep}learning${path.sep}`,
  `${path.sep}__tests__${path.sep}`,
  `${path.sep}test${path.sep}`,
];
const allowedExtensions = new Set(['.js', '.jsx', '.ts', '.tsx']);
const textAttributeNames = new Set([
  'aria-label',
  'aria-description',
  'alt',
  'description',
  'emptyMessage',
  'helperText',
  'label',
  'placeholder',
  'title',
]);
const objectPropertyNames = new Set([
  'description',
  'emptyMessage',
  'helperText',
  'label',
  'message',
  'placeholder',
  'selectText',
  'subtitle',
  'title',
]);

function isTestFile(filePath) {
  return /\.(spec|test)\.[jt]sx?$/.test(filePath) || filePath.endsWith('.d.ts');
}

function isFixtureFile(filePath) {
  return /(^|[./])fakeData\.[jt]sx?$/.test(path.basename(filePath));
}

function isAllowedFile(filePath) {
  if (!allowedExtensions.has(path.extname(filePath))) {
    return true;
  }

  if (isTestFile(filePath) || isFixtureFile(filePath)) {
    return true;
  }

  return allowedDirectoryFragments.some((fragment) => filePath.includes(fragment));
}

function getSourceFiles(directoryPath) {
  const results = [];
  const entries = fs.readdirSync(directoryPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(directoryPath, entry.name);

    if (entry.isDirectory()) {
      results.push(...getSourceFiles(fullPath));
      continue;
    }

    if (!allowedExtensions.has(path.extname(fullPath))) {
      continue;
    }

    if (!isAllowedFile(fullPath)) {
      results.push(fullPath);
    }
  }

  return results;
}

function parseSource(content, filePath) {
  return parser.parse(content, {
    sourceFilename: filePath,
    sourceType: 'unambiguous',
    plugins: ['decorators-legacy', 'jsx', 'typescript'],
    errorRecovery: true,
  });
}

function hasLetters(text) {
  return /[A-Za-zÀ-ÿ]/.test(text);
}

function looksLikeTranslationKey(text) {
  return /^com_[a-z0-9_]+$/i.test(text);
}

function looksTechnical(text) {
  return (
    /^(?:routed|spawn|chain):/.test(text) ||
    /^(https?:\/\/|\/|#|[A-Za-z]:\\)/.test(text) ||
    /^[a-z0-9_.:/@#?=&%+-]+$/i.test(text) ||
    /^[A-Z0-9_]+$/.test(text) ||
    /^(true|false|null|undefined)$/i.test(text)
  );
}

function looksLikeCssUtilities(text) {
  const tokens = text.trim().split(/\s+/);
  if (tokens.length === 0) {
    return false;
  }

  return (
    tokens.every((token) => /^[!a-z0-9_:[\]()./%#,'"=-]+$/i.test(token)) &&
    tokens.some((token) => /[-:[\]/]/.test(token))
  );
}

function looksLikeUserFacingText(text) {
  const value = text
    .replace(/\$\{[^}]*\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (value.length < 2 || !hasLetters(value)) {
    return false;
  }

  if (/^var\(\s*\)$/.test(value)) {
    return false;
  }

  if (/^\$?\s*[KMBT]$/i.test(value)) {
    return false;
  }

  if (looksLikeTranslationKey(value) || looksTechnical(value) || looksLikeCssUtilities(value)) {
    return false;
  }

  return /[\s.!?,'":;()]/.test(value) || /^[A-ZÀ-Ý]/.test(value);
}

function getLineNumber(node) {
  return node.loc?.start?.line ?? 1;
}

function getJsxName(nameNode) {
  if (nameNode == null) {
    return '';
  }

  if (nameNode.type === 'JSXIdentifier') {
    return nameNode.name;
  }

  if (nameNode.type === 'JSXNamespacedName') {
    return `${nameNode.namespace.name}:${nameNode.name.name}`;
  }

  return '';
}

function getPropertyName(keyNode) {
  if (keyNode == null) {
    return '';
  }

  if (keyNode.type === 'Identifier') {
    return keyNode.name;
  }

  if (keyNode.type === 'StringLiteral') {
    return keyNode.value;
  }

  return '';
}

function getTemplateLiteralText(node) {
  return node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join('${}');
}

function getStringText(node) {
  if (node == null) {
    return null;
  }

  if (node.type === 'StringLiteral') {
    return node.value;
  }

  if (node.type === 'TemplateLiteral') {
    return getTemplateLiteralText(node);
  }

  if (node.type === 'JSXExpressionContainer') {
    return getStringText(node.expression);
  }

  return null;
}

function isGeneratedHtmlTemplate(text) {
  const trimmed = text.trimStart();
  return trimmed.startsWith('<!DOCTYPE html>') || trimmed === '<tr>${}</tr>';
}

function addViolation(violations, filePath, node, text, context) {
  if (!looksLikeUserFacingText(text)) {
    return;
  }

  violations.push({
    filePath,
    line: getLineNumber(node),
    text: text.replace(/\s+/g, ' ').trim(),
    context,
  });
}

function analyzeFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const ast = parseSource(content, filePath);
  const violations = [];

  traverse(ast, {
    JSXText(nodePath) {
      addViolation(violations, filePath, nodePath.node, nodePath.node.value, 'JSX text');
    },
    JSXAttribute(nodePath) {
      if (!textAttributeNames.has(getJsxName(nodePath.node.name))) {
        return;
      }

      const text = getStringText(nodePath.node.value);
      if (text == null) {
        return;
      }

      addViolation(violations, filePath, nodePath.node, text, 'JSX attribute');
    },
    ObjectProperty(nodePath) {
      if (!objectPropertyNames.has(getPropertyName(nodePath.node.key))) {
        return;
      }

      const text = getStringText(nodePath.node.value);
      if (text == null) {
        return;
      }

      addViolation(violations, filePath, nodePath.node, text, 'object property');
    },
    ReturnStatement(nodePath) {
      const text = getStringText(nodePath.node.argument);
      if (text == null) {
        return;
      }

      if (isGeneratedHtmlTemplate(text)) {
        return;
      }

      addViolation(violations, filePath, nodePath.node, text, 'returned string');
    },
  });

  return violations;
}

function main() {
  const files = targetDirectories.flatMap((dir) => getSourceFiles(path.join(repoRoot, dir)));
  const violations = files.flatMap((filePath) => analyzeFile(filePath));

  if (violations.length === 0) {
    console.log('No hardcoded frontend localization issues detected.');
    return;
  }

  console.error('Detected likely hardcoded user-facing text outside approved EN/FR sources:\n');
  for (const violation of violations) {
    const relativePath = path.relative(repoRoot, violation.filePath).replace(/\\/g, '/');
    console.error(`${relativePath}:${violation.line} [${violation.context}] "${violation.text}"`);
  }

  process.exitCode = 1;
}

main();
