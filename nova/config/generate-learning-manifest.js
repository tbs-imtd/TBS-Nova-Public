/**
 * Generates api/data/learningContentManifest.json from the Learning Hub and
 * FAQ content in client/src/content. The API validates learning event and
 * progress identifiers against this manifest so that fabricated ids can never
 * enter analytics or a user's progress record.
 *
 * Run `npm run build:learning-manifest` after editing learning content; a spec
 * fails when the committed manifest no longer matches the content.
 *
 * The content is authored as ESM TypeScript inside the client workspace, so it
 * is transpiled to CommonJS in a temp directory before being loaded here.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const legacyAliases = require('./learning-legacy-aliases.json');

const repoRoot = path.resolve(__dirname, '..');
const outputPath = path.join(repoRoot, 'api', 'data', 'learningContentManifest.json');

const compileContent = () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'learning-manifest-'));
  execFileSync(
    process.execPath,
    [
      path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
      path.join(repoRoot, 'client/src/content/learning/index.ts'),
      path.join(repoRoot, 'client/src/content/faq/index.ts'),
      '--outDir',
      outDir,
      '--module',
      'commonjs',
      '--target',
      'es2020',
      '--moduleResolution',
      'node',
      '--esModuleInterop',
      '--skipLibCheck',
    ],
    { cwd: repoRoot, stdio: 'inherit' },
  );
  return outDir;
};

const collect = (outDir) => {
  const { getLearningHubContent } = require(path.join(outDir, 'learning/index.js'));
  const { getFAQContent } = require(path.join(outDir, 'faq/index.js'));

  const modules = {};
  const paths = {};
  const labs = {};
  const knowledgeChecks = {};
  const helpIds = new Set();
  let contentVersion = null;

  /* Ids are locale- and classification-invariant, but iterate every variant so a
     divergence surfaces as an extra id rather than a silently missing one. */
  for (const langcode of ['en', 'fr']) {
    for (const protectedBEnabled of [false, true]) {
      const content = getLearningHubContent({ langcode, protectedBEnabled });
      contentVersion = content.contentVersion ?? contentVersion;
      for (const module of content.modules) {
        // Retain labels accepted by older clients when visible terminology changes.
        const checklistAliases = modules[module.id]?.checklistAliases ?? {
          ...legacyAliases.modules[module.id],
        };
        module.checklistItemIds.forEach((itemId, index) => {
          checklistAliases[`item-${index + 1}`] = itemId;
          const translatedItem = module.checklist[index];
          if (translatedItem) {
            checklistAliases[translatedItem] = itemId;
          }
        });
        modules[module.id] = {
          audience: module.audiences?.[0] ?? null,
          checklistItemIds: module.checklistItemIds ?? [],
          knowledgeCheckIds: module.knowledgeCheckIds ?? [],
          checklistAliases,
        };
      }
      for (const learningPath of content.paths) {
        paths[learningPath.id] = {
          audience: learningPath.audiences?.[0] ?? null,
          moduleIds: learningPath.moduleIds ?? [],
          labIds: learningPath.labIds ?? [],
        };
      }
      for (const lab of content.labs) {
        const instructionAliases = labs[lab.id]?.instructionAliases ?? {
          ...legacyAliases.labs[lab.id],
        };
        lab.instructionIds.forEach((instructionId, index) => {
          instructionAliases[`step-${index + 1}`] = instructionId;
          const translatedInstruction = lab.instructions[index];
          if (translatedInstruction) {
            instructionAliases[translatedInstruction] = instructionId;
          }
        });
        labs[lab.id] = {
          audience: lab.audiences?.[0] ?? null,
          instructionIds: lab.instructionIds ?? [],
          knowledgeCheckIds: lab.knowledgeCheckIds ?? [],
          instructionAliases,
        };
      }
      for (const check of content.knowledgeChecks) {
        knowledgeChecks[check.id] = {
          moduleId: check.relatedModuleId ?? null,
          audience: modules[check.relatedModuleId]?.audience ?? null,
          choiceIds: check.choices.map((choice) => choice.id),
          correctChoiceIds: check.correctChoiceIds,
        };
      }

      const faq = getFAQContent({ langcode, protectedBEnabled });
      for (const category of faq.categories ?? []) {
        helpIds.add(category.id);
        for (const item of category.items ?? []) {
          helpIds.add(item.id);
        }
      }
    }
  }

  return { contentVersion, modules, paths, labs, knowledgeChecks, helpIds };
};

const sortRecord = (record) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

const buildManifest = () => {
  const outDir = compileContent();
  try {
    const collected = collect(outDir);
    return {
      contentVersion: collected.contentVersion,
      modules: sortRecord(collected.modules),
      paths: sortRecord(collected.paths),
      labs: sortRecord(collected.labs),
      knowledgeChecks: sortRecord(collected.knowledgeChecks),
      helpIds: [...collected.helpIds].sort((a, b) => a.localeCompare(b)),
    };
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const serializeManifest = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`;

if (require.main === module) {
  const manifest = buildManifest();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, serializeManifest(manifest));
  console.log(
    `Wrote ${path.relative(repoRoot, outputPath)} (content version ${manifest.contentVersion}): ` +
      `${Object.keys(manifest.modules).length} modules, ${Object.keys(manifest.paths).length} paths, ` +
      `${Object.keys(manifest.labs).length} labs, ` +
      `${Object.keys(manifest.knowledgeChecks).length} knowledge checks, ` +
      `${manifest.helpIds.length} help ids`,
  );
}

module.exports = { buildManifest, serializeManifest, outputPath };
