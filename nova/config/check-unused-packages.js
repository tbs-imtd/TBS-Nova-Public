const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const localDepcheckBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'depcheck.cmd' : 'depcheck',
);
const depcheckBin = process.env.DEPCHECK_BIN || localDepcheckBin;

const workspaceChecks = [
  {
    label: 'Root `package.json`',
    cwd: rootDir,
    packageJson: 'package.json',
    ignore: [],
  },
  {
    label: 'Client `client/package.json`',
    cwd: path.join(rootDir, 'client'),
    packageJson: 'client/package.json',
    ignore: [
      '@emotion/is-prop-valid',
      'docx-preview',
      'jszip',
      'mermaid',
      'micromark-extension-llm-math',
      'pptx-preview',
      'react-window',
      'react-vtree',
      'recharts',
    ],
  },
  {
    label: 'API `api/package.json`',
    cwd: path.join(rootDir, 'api'),
    packageJson: 'api/package.json',
    ignore: ['@opentelemetry/exporter-trace-otlp-http'],
  },
  {
    label: 'Package Client `packages/client/package.json`',
    cwd: path.join(rootDir, 'packages/client'),
    packageJson: 'packages/client/package.json',
    ignore: ['@emotion/is-prop-valid'],
  },
  {
    label: 'Package API `packages/api/package.json`',
    cwd: path.join(rootDir, 'packages/api'),
    packageJson: 'packages/api/package.json',
    ignore: [],
  },
];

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

function getDependencyEntries(packageJson) {
  return {
    ...(packageJson.dependencies ?? {}),
    ...(packageJson.devDependencies ?? {}),
    ...(packageJson.peerDependencies ?? {}),
    ...(packageJson.optionalDependencies ?? {}),
  };
}

function readPackageJson(packageJsonPath) {
  return JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
}

function getWorkspacePackageJsonPaths() {
  const { workspaces = [] } = readPackageJson(path.join(rootDir, 'package.json'));

  return workspaces.flatMap((workspace) => {
    if (!workspace.endsWith('/*')) {
      return [path.join(rootDir, workspace, 'package.json')];
    }

    const workspaceRoot = path.join(rootDir, workspace.slice(0, -2));
    if (!fs.existsSync(workspaceRoot)) {
      return [];
    }

    return fs
      .readdirSync(workspaceRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(workspaceRoot, entry.name, 'package.json'));
  });
}

function getWorkspacePackages() {
  return getWorkspacePackageJsonPaths().reduce((workspacePackages, packageJsonPath) => {
    if (!fs.existsSync(packageJsonPath)) {
      return workspacePackages;
    }

    const packageJson = readPackageJson(packageJsonPath);
    if (typeof packageJson.name === 'string') {
      workspacePackages.set(packageJson.name, packageJson);
    }

    return workspacePackages;
  }, new Map());
}

function getProvidedWorkspacePeerDependencies(check, workspacePackages) {
  const packageJson = readPackageJson(path.join(rootDir, check.packageJson));
  const runtimeDependencies = {
    ...(packageJson.dependencies ?? {}),
    ...(packageJson.optionalDependencies ?? {}),
  };

  return Object.keys(runtimeDependencies).flatMap((dependencyName) => {
    const workspacePackage = workspacePackages.get(dependencyName);
    return Object.keys(workspacePackage?.peerDependencies ?? {});
  });
}

function readPackageJsonAtRef(baseRef, packageJsonPath) {
  if (!baseRef) {
    return null;
  }

  try {
    const packageJson = execFileSync('git', ['show', `${baseRef}:${packageJsonPath}`], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    return JSON.parse(packageJson);
  } catch {
    return null;
  }
}

function getChangedDependencyNames(check, options) {
  if (!options.changedOnly) {
    return null;
  }

  const currentPackageJsonPath = path.join(rootDir, check.packageJson);
  if (!fs.existsSync(currentPackageJsonPath)) {
    return new Set();
  }

  const basePackageJson = readPackageJsonAtRef(options.baseRef, check.packageJson);
  if (!basePackageJson) {
    return new Set();
  }

  const currentDependencies = getDependencyEntries(
    JSON.parse(fs.readFileSync(currentPackageJsonPath, 'utf8')),
  );
  const baseDependencies = getDependencyEntries(basePackageJson);

  return new Set(
    Object.entries(currentDependencies)
      .filter(([dependencyName, version]) => baseDependencies[dependencyName] !== version)
      .map(([dependencyName]) => dependencyName),
  );
}

function runDepcheck({ cwd, ignore }) {
  if (!process.env.DEPCHECK_BIN && !fs.existsSync(depcheckBin)) {
    throw new Error(
      `depcheck is not installed at ${depcheckBin}. Run npm install --no-save --no-package-lock depcheck first.`,
    );
  }

  const args = ['--json'];
  if (ignore.length > 0) {
    args.push(`--ignores=${ignore.join(',')}`);
  }

  const result = spawnSync(depcheckBin, args, {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });

  if (result.status !== 0 && !result.stdout.trim()) {
    throw new Error(result.stderr.trim() || `depcheck failed in ${cwd}`);
  }

  return JSON.parse(result.stdout || '{}');
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const workspacePackages = getWorkspacePackages();
  const findings = workspaceChecks.reduce((result, check) => {
    if (!fs.existsSync(path.join(rootDir, check.packageJson))) {
      return result;
    }

    const changedDependencyNames = getChangedDependencyNames(check, options);
    if (changedDependencyNames?.size === 0) {
      return result;
    }

    const ignore = [
      ...new Set([
        ...check.ignore,
        ...getProvidedWorkspacePeerDependencies(check, workspacePackages),
      ]),
    ];
    const depcheckResult = runDepcheck({ ...check, ignore });
    const dependencies = (depcheckResult.dependencies ?? []).filter(
      (dependencyName) => !changedDependencyNames || changedDependencyNames.has(dependencyName),
    );

    if (dependencies.length > 0) {
      result[check.label] = dependencies;
    }

    return result;
  }, {});

  console.log(JSON.stringify(findings, null, 2));

  if (Object.keys(findings).length > 0) {
    process.exitCode = 1;
  }
}

main();
