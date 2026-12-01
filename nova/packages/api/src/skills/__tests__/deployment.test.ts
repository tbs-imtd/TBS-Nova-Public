import fs from 'fs';
import os from 'os';
import path from 'path';
import { Types } from 'mongoose';
import { logger } from '@librechat/data-schemas';
import type { CodeEnvRef } from 'librechat-data-provider';
import type { DeploymentSkillBaseMethods } from '../deployment';
import {
  DEPLOYMENT_SKILLS_DIR_ENV,
  createDeploymentSkillMethods,
  getDeploymentSkillIds,
  initializeDeploymentSkills,
  loadDeploymentSkillsFromDirectory,
  mergeDeploymentSkillIds,
  resolveDeploymentSkillDirectory,
} from '../deployment';

const DESCRIPTION = 'Use this skill when the deployment needs a shared testing fixture.';

let tempRoots: string[] = [];

async function makeTempRoot(): Promise<string> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'deployment-skills-'));
  tempRoots.push(root);
  return root;
}

async function writeDeploymentSkill(
  root: string,
  options: {
    skillsDir?: string;
    folder?: string;
    name?: string;
    alwaysApply?: boolean;
    frontmatter?: string;
  } = {},
): Promise<string> {
  const skillsDir = options.skillsDir ?? 'skill';
  const folder = options.folder ?? options.name ?? 'analysis-kit';
  const name = options.name ?? folder;
  const skillDir = path.join(root, skillsDir, folder);
  await fs.promises.mkdir(path.join(skillDir, 'references'), { recursive: true });
  await fs.promises.mkdir(path.join(skillDir, 'assets'), { recursive: true });
  await fs.promises.writeFile(
    path.join(skillDir, 'SKILL.md'),
    options.frontmatter ??
      [
        '---',
        `name: ${name}`,
        `description: ${DESCRIPTION}`,
        'allowed-tools:',
        '  - execute_code',
        'required-capabilities:',
        '  - execute_code',
        'disable-model-invocation: true',
        'user-invocable: false',
        `always-apply: ${options.alwaysApply === true ? 'true' : 'false'}`,
        '---',
        '',
        '# Analysis Kit',
        '',
        'Read references/guide.txt before answering.',
      ].join('\n'),
  );
  await fs.promises.writeFile(path.join(skillDir, 'references', 'guide.txt'), 'reference notes');
  await fs.promises.writeFile(path.join(skillDir, 'assets', 'pixel.bin'), Buffer.from([0, 1, 2]));
  return skillDir;
}

function encodeTestCursor(row: { _id: Types.ObjectId; updatedAt: Date }): string {
  return Buffer.from(
    JSON.stringify({
      updatedAt: row.updatedAt.toISOString(),
      _id: row._id.toString(),
    }),
  ).toString('base64');
}

afterEach(async () => {
  const emptyRoot = await makeTempRoot();
  await initializeDeploymentSkills({ projectRoot: emptyRoot, env: {} });
  await Promise.all(
    tempRoots.map((root) => fs.promises.rm(root, { recursive: true, force: true })),
  );
  tempRoots = [];
});

describe('resolveDeploymentSkillDirectory', () => {
  it('defaults to project root ./skill', () => {
    const root = path.join(os.tmpdir(), 'librechat-root');
    expect(resolveDeploymentSkillDirectory({ projectRoot: root, env: {} })).toEqual({
      directory: path.join(root, 'skill'),
      explicitlyConfigured: false,
    });
  });

  it('honors a relative DEPLOYMENT_SKILLS_DIR override', () => {
    const root = path.join(os.tmpdir(), 'librechat-root');
    const env = { [DEPLOYMENT_SKILLS_DIR_ENV]: 'config/skills' };
    expect(resolveDeploymentSkillDirectory({ projectRoot: root, env })).toEqual({
      directory: path.join(root, 'config', 'skills'),
      explicitlyConfigured: true,
    });
  });
});

describe('loadDeploymentSkillsFromDirectory', () => {
  it('discovers all bundled Nova packages and nested files', async () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const registry = await loadDeploymentSkillsFromDirectory(path.join(projectRoot, 'skill'), {
      projectRoot,
    });

    expect(
      registry
        .list()
        .map((skill) => skill.name)
        .sort(),
    ).toEqual([
      'data-visualization',
      'doc-coauthoring',
      'docx',
      'html',
      'internal-comms',
      'microsoft-365',
      'pdf',
      'pptx',
      'skill-creator',
      'tbs-communications',
      'xlsx',
    ]);
    expect(
      registry
        .list()
        .find((skill) => skill.name === 'internal-comms')
        ?.files.some((file) => file.relativePath === 'references/templates.md'),
    ).toBe(true);
    expect(registry.list().find((skill) => skill.name === 'internal-comms')?.body).toContain(
      'skills/internal-comms/references/templates.md',
    );
    const tbsCommunications = registry.list().find((skill) => skill.name === 'tbs-communications');
    expect(tbsCommunications?.alwaysApply).toBe(false);
    expect(tbsCommunications?.requiredCapabilities).toBeUndefined();
    /** Helper modules and their API index ship; their `*_test.py` siblings do not. */
    expect(tbsCommunications?.files.map((file) => file.relativePath).sort()).toEqual([
      'references/policy-and-content.md',
      'references/visual-identity.md',
      'scripts/API.md',
      'scripts/nova_bilingual.py',
    ]);
    expect(tbsCommunications?.body).toContain(
      'skills/tbs-communications/references/policy-and-content.md',
    );
    const microsoft365 = registry.list().find((skill) => skill.name === 'microsoft-365');
    expect(microsoft365).toMatchObject({
      alwaysApply: false,
      files: expect.arrayContaining([
        expect.objectContaining({ relativePath: 'references/cloud-writes.md' }),
        expect.objectContaining({ relativePath: 'references/offline.md' }),
        expect.objectContaining({ relativePath: 'references/teams.md' }),
      ]),
    });
    expect(microsoft365?.requiredCapabilities).toBeUndefined();
    expect(microsoft365?.allowedTools).toBeUndefined();
    expect(microsoft365?.body).toContain('Never retry a');
    expect(microsoft365?.description).toContain('Teams');
    [
      'data-visualization',
      'doc-coauthoring',
      'docx',
      'internal-comms',
      'pdf',
      'pptx',
      'xlsx',
    ].forEach((name) => {
      expect(registry.list().find((skill) => skill.name === name)?.body).toContain(
        'skills/tbs-communications/references/',
      );
    });
  });

  it('makes data visualization model-discoverable without replacing editable workbooks', async () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const registry = await loadDeploymentSkillsFromDirectory(path.join(projectRoot, 'skill'), {
      projectRoot,
    });
    const skill = registry.list().find((candidate) => candidate.name === 'data-visualization');

    expect(skill).toMatchObject({
      isPublic: true,
      deployment: true,
      alwaysApply: false,
      requiredCapabilities: ['execute_code'],
    });
    expect(skill?.disableModelInvocation).not.toBe(true);
    expect(skill?.description).toContain('interactive HTML');
    expect(skill?.body).toContain('This skill complements the `xlsx` skill');
    expect(skill?.body).toContain('Do not add HTML merely because the source is XLSX or CSV');
    expect(skill?.body).toContain('self-contained offline HTML');
    expect(skill?.body).toContain("Nova's in-app HTML preview removes generated scripts");
  });

  it('limits data visualization to the pinned Code Interpreter runtime baseline', async () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const registry = await loadDeploymentSkillsFromDirectory(path.join(projectRoot, 'skill'), {
      projectRoot,
    });
    const body = registry.list().find((skill) => skill.name === 'data-visualization')?.body;

    expect(body).toBeDefined();
    ['pandas', 'numpy', 'matplotlib', 'seaborn', 'plotly'].forEach((component) => {
      expect(body).toContain(component);
    });
    expect(body).toContain('Never install packages');
  });

  it('limits Office skills to the pinned Code Interpreter runtime baseline', async () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const registry = await loadDeploymentSkillsFromDirectory(path.join(projectRoot, 'skill'), {
      projectRoot,
    });
    const officeRuntimeComponents = {
      docx: ['python-docx'],
      pdf: ['reportlab', 'PyPDF2', 'pdfminer.six', 'pdf-lib', 'Poppler Utilities'],
      pptx: ['pptxgenjs', 'python-pptx'],
      xlsx: ['openpyxl', 'pandas', 'xlsxwriter', 'exceljs'],
    };

    Object.entries(officeRuntimeComponents).forEach(([name, components]) => {
      const body = registry.list().find((skill) => skill.name === name)?.body;

      expect(body).toBeDefined();
      components.forEach((component) => expect(body).toContain(component));
      expect(body).toContain('Never install packages');
    });
  });

  it('tells file-producing skills exactly which pictures can be released', async () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const registry = await loadDeploymentSkillsFromDirectory(path.join(projectRoot, 'skill'), {
      projectRoot,
    });
    const body = (name: string) =>
      registry
        .list()
        .find((skill) => skill.name === name)
        ?.body.replace(/\s+/g, ' ') ?? '';

    ['data-visualization', 'docx', 'html', 'pdf', 'pptx', 'xlsx'].forEach((name) => {
      expect(body(name)).toContain(
        "Nova's required safety checks can check plain PNG and JPEG pictures and native Office charts, but not other picture formats, pictures with EXIF data, other embedded objects, pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those cannot be released.",
      );
      expect(body(name)).toContain('/mnt/data/.nova-tmp');
      // Only /mnt/data/scripts/ survives to the next bash_tool call.
      expect(body(name)).toContain(
        'are scratch for the same call only; they do not persist to the next call.',
      );
      expect(body(name)).toContain('/mnt/data/scripts/');
      expect(body(name)).not.toContain('cannot yet check pictures');
    });
    expect(body('data-visualization')).toContain('**PNG** for a static chart');
    expect(body('data-visualization')).toContain('Never embed a base64 `data:` URI');
    expect(body('docx')).toContain('Insert pictures as PNG or JPEG.');
    expect(body('pdf')).toContain('Do not draw raster images, logos, or photos into an output PDF');
    expect(body('pdf')).toContain('/mnt/data/.nova-tmp/page');
    expect(body('pptx')).toContain('Use PNG or JPEG for pictures and icons');
    expect(body('pptx')).toContain(
      'node /mnt/data/scripts/build.js && python3 /mnt/data/pptx/scripts/validate_pptx.py',
    );
    // NODE_PATH resolves only CommonJS require, not ESM import.
    expect(body('pptx')).toContain("const pptxgen = require('pptxgenjs')");
    // A free-text addShape name writes an invalid preset that PowerPoint drops.
    expect(body('pptx')).toContain('Pass `pptx.ShapeType` constants to `addShape`');
    // pptxgenjs writes title placeholders at index 100+; the validator matches them by type.
    expect(body('pptx')).toContain("type: 'title'");
    expect(body('pptx')).toContain(
      "slide.addText('Descriptive slide title', { placeholder: 'slideTitle' })",
    );
    expect(body('pptx')).toContain('Never edit the package XML after the build.');
    expect(body('pptx')).toContain('There is no `addLine`');
    expect(body('pptx')).toContain('An `addText` array holds `{ text, options }` objects');
    expect(body('pptx')).toContain('do not read or grep the package source');
    expect(body('xlsx')).toContain('Insert pictures only as PNG or JPEG.');
  });

  it('ships the html skill with its check and the file hand-off rules', async () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const registry = await loadDeploymentSkillsFromDirectory(path.join(projectRoot, 'skill'), {
      projectRoot,
    });
    const skill = registry.list().find((candidate) => candidate.name === 'html');
    const body = skill?.body.replace(/\s+/g, ' ') ?? '';

    expect(skill).toMatchObject({
      isPublic: true,
      deployment: true,
      alwaysApply: false,
      requiredCapabilities: ['execute_code'],
    });
    expect(skill?.files.map((file) => file.relativePath)).toEqual(['scripts/check_html.py']);
    expect(body).toContain('Never paste the page source in chat instead of the file.');
    expect(body).toContain(
      'python3 /mnt/data/scripts/build_page.py && python3 /mnt/data/html/scripts/check_html.py',
    );
    expect(body).toContain('never with `create_file` or `edit_file`');
    expect(body).toContain('Publish the page with `publish_artifact`');
    expect(body).toContain(
      "interactive features work when the downloaded file is opened in a browser, not in Nova's preview",
    );
    expect(
      registry.list().find((candidate) => candidate.name === 'data-visualization')?.body,
    ).toContain('invoke `html` and run its `check_html.py`');
  });

  it('treats a missing default directory as an empty deployment catalog', async () => {
    const root = await makeTempRoot();
    const registry = await loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), {
      projectRoot: root,
    });
    expect(registry.list()).toEqual([]);
  });

  it('fails startup validation when an explicitly configured directory is missing', async () => {
    const root = await makeTempRoot();
    await expect(
      loadDeploymentSkillsFromDirectory(path.join(root, 'missing-skills'), {
        projectRoot: root,
        explicitlyConfigured: true,
      }),
    ).rejects.toThrow(/Deployment skills directory not found/);
  });

  it('loads bundled skills and their files without touching the DB', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, { name: 'analysis-kit', alwaysApply: true });

    const registry = await loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), {
      projectRoot: root,
    });
    const [skill] = registry.list();

    expect(skill).toMatchObject({
      name: 'analysis-kit',
      description: DESCRIPTION,
      source: 'deployment',
      deployment: true,
      isPublic: true,
      alwaysApply: true,
      allowedTools: ['execute_code'],
      requiredCapabilities: ['execute_code'],
      disableModelInvocation: true,
      userInvocable: false,
      authorName: 'Deployment',
      sourceMetadata: { deployment: true, directory: 'skill/analysis-kit' },
    });
    expect(skill.fileCount).toBe(2);
    expect(skill.files.map((file) => [file.relativePath, file.category])).toEqual([
      ['assets/pixel.bin', 'asset'],
      ['references/guide.txt', 'reference'],
    ]);
    expect(skill.files.find((file) => file.relativePath === 'references/guide.txt')).toMatchObject({
      source: 'deployment',
      content: 'reference notes',
      isBinary: false,
      mimeType: 'text/plain',
    });
    expect(skill.files.find((file) => file.relativePath === 'assets/pixel.bin')).toMatchObject({
      isBinary: true,
    });
  });

  it('validates SKILL.md frontmatter at startup', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, {
      name: 'bad-frontmatter',
      frontmatter: [
        '---',
        'name: bad-frontmatter',
        `description: ${DESCRIPTION}`,
        'unknown-key: nope',
        '---',
        '',
        'Body',
      ].join('\n'),
    });

    await expect(
      loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), { projectRoot: root }),
    ).rejects.toThrow(/frontmatter\.unknown-key/);
  });

  it('validates bundled file paths at startup', async () => {
    const root = await makeTempRoot();
    const skillDir = await writeDeploymentSkill(root, { name: 'bad-path' });
    await fs.promises.writeFile(path.join(skillDir, 'references', 'bad path.txt'), 'bad');

    await expect(
      loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), { projectRoot: root }),
    ).rejects.toThrow(/relativePath: Relative path contains invalid characters/);
  });

  it('ships helper modules and their API index but never their test files', async () => {
    const root = await makeTempRoot();
    const skillDir = await writeDeploymentSkill(root, { name: 'helper-skill' });
    const scripts = path.join(skillDir, 'scripts');
    await fs.promises.mkdir(path.join(scripts, '__pycache__'), { recursive: true });
    await fs.promises.writeFile(path.join(scripts, 'nova_xlsx.py'), 'def build():\n    pass\n');
    await fs.promises.writeFile(path.join(scripts, 'API.md'), '# API\n');
    await fs.promises.writeFile(path.join(scripts, 'foo_test.py'), 'def test_foo():\n    pass\n');
    await fs.promises.writeFile(path.join(scripts, 'foo_test.mjs'), 'test("foo", () => {});\n');
    await fs.promises.writeFile(
      path.join(scripts, '__pycache__', 'nova_xlsx.cpython-311.pyc'),
      Buffer.from([0, 1, 2]),
    );

    const registry = await loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), {
      projectRoot: root,
    });
    const relativePaths = registry
      .list()
      .find((skill) => skill.name === 'helper-skill')
      ?.files.map((file) => file.relativePath);

    expect(relativePaths).toContain('scripts/nova_xlsx.py');
    expect(relativePaths).toContain('scripts/API.md');
    expect(relativePaths).not.toContain('scripts/foo_test.py');
    expect(relativePaths).not.toContain('scripts/foo_test.mjs');
    expect(relativePaths?.some((relativePath) => relativePath.includes('__pycache__'))).toBe(false);
  });

  it('rejects duplicate deployment skill names', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, { folder: 'one', name: 'duplicate-name' });
    await writeDeploymentSkill(root, { folder: 'two', name: 'duplicate-name' });

    await expect(
      loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), { projectRoot: root }),
    ).rejects.toThrow(/Duplicate deployment skill name "duplicate-name"/);
  });

  it('changes the numeric cache version when any package file changes', async () => {
    const root = await makeTempRoot();
    const skillDir = await writeDeploymentSkill(root, { name: 'versioned-skill' });
    const first = await loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), {
      projectRoot: root,
    });
    const firstVersion = first.list()[0].version;

    await fs.promises.writeFile(
      path.join(skillDir, 'references', 'guide.txt'),
      'changed reference notes',
    );
    const second = await loadDeploymentSkillsFromDirectory(path.join(root, 'skill'), {
      projectRoot: root,
    });

    expect(Number.isInteger(firstVersion)).toBe(true);
    expect(firstVersion).toBeGreaterThan(0);
    expect(second.list()[0].version).not.toBe(firstVersion);
  });
});

describe('createDeploymentSkillMethods', () => {
  it('merges deployment skills into read paths while stripping them from DB calls', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, {
      skillsDir: 'config/skills',
      name: 'analysis-kit',
      alwaysApply: true,
    });
    await initializeDeploymentSkills({
      projectRoot: root,
      env: { [DEPLOYMENT_SKILLS_DIR_ENV]: 'config/skills' },
    });

    const deploymentId = getDeploymentSkillIds()[0];
    const dbId = new Types.ObjectId();
    const dbAuthor = new Types.ObjectId();
    const dbSkill = {
      _id: dbId,
      name: 'db-skill',
      description: 'A persisted skill.',
      body: 'persisted body',
      author: dbAuthor,
      version: 3,
      fileCount: 0,
      updatedAt: new Date(0),
    };
    const base: DeploymentSkillBaseMethods = {
      getSkillById: jest.fn(async (id) => (id.toString() === dbId.toString() ? dbSkill : null)),
      getSkillByName: jest.fn(async (name) => (name === dbSkill.name ? dbSkill : null)),
      listSkillsByAccess: jest.fn(async () => ({
        skills: [dbSkill],
        has_more: false,
        after: null,
      })),
      listAlwaysApplySkills: jest.fn(async () => ({
        skills: [{ _id: dbId, name: 'db-always', body: 'db always', author: dbAuthor }],
        has_more: false,
        after: null,
      })),
      listSkillFiles: jest.fn(async () => []),
      getSkillFileByPath: jest.fn(async () => null),
      updateSkillFileContent: jest.fn(async () => undefined),
      updateSkillFileCodeEnvIds: jest.fn(async (updates) => ({
        matchedCount: updates.length,
        modifiedCount: updates.length,
      })),
    };

    const methods = createDeploymentSkillMethods(base);
    const mergedIds = mergeDeploymentSkillIds([dbId]);

    expect(mergedIds.map((id) => id.toString())).toEqual([
      dbId.toString(),
      deploymentId.toString(),
    ]);

    const deploymentSkill = await methods.getSkillById(deploymentId);
    expect(deploymentSkill).toMatchObject({ name: 'analysis-kit', source: 'deployment' });
    expect(base.getSkillById).not.toHaveBeenCalled();

    const listed = await methods.listSkillsByAccess?.({
      accessibleIds: mergedIds,
      limit: 10,
    });
    expect(listed?.skills.map((skill) => skill.name).sort()).toEqual(['analysis-kit', 'db-skill']);
    expect(base.listSkillsByAccess).toHaveBeenCalledWith({
      accessibleIds: [dbId],
      limit: 10,
    });

    const alwaysApply = await methods.listAlwaysApplySkills?.({
      accessibleIds: mergedIds,
      limit: 10,
    });
    expect(alwaysApply?.skills.map((skill) => skill.name).sort()).toEqual([
      'analysis-kit',
      'db-always',
    ]);
    expect(base.listAlwaysApplySkills).toHaveBeenCalledWith({
      accessibleIds: [dbId],
      limit: 10,
    });

    const files = await methods.listSkillFiles?.(deploymentId);
    expect(files?.map((file) => file.relativePath).sort()).toEqual([
      'assets/pixel.bin',
      'references/guide.txt',
    ]);
    const guideFile = files?.find((file) => file.relativePath === 'references/guide.txt');
    expect(guideFile?._id).toBeInstanceOf(Types.ObjectId);
    expect(guideFile?.skillId.toString()).toBe(deploymentId.toString());
    expect(guideFile).toMatchObject({
      file_id: expect.any(String),
      filename: 'guide.txt',
      source: 'deployment',
      mimeType: 'text/plain',
      bytes: 'reference notes'.length,
      category: 'reference',
      isExecutable: false,
      author: expect.any(Types.ObjectId),
    });
    expect(guideFile?.createdAt.getTime()).toEqual(expect.any(Number));
    expect(guideFile?.updatedAt.getTime()).toEqual(expect.any(Number));
    expect(guideFile).not.toHaveProperty('content');
    expect(base.listSkillFiles).not.toHaveBeenCalled();

    await methods.updateSkillFileContent?.(deploymentId, 'references/guide.txt', {
      content: 'updated content',
      isBinary: false,
    });
    const updatedFile = await methods.getSkillFileByPath?.(deploymentId, 'references/guide.txt');
    expect(updatedFile?.content).toBe('updated content');
    expect(base.updateSkillFileContent).not.toHaveBeenCalled();

    const codeEnvRef: CodeEnvRef = {
      kind: 'skill',
      id: deploymentId.toString(),
      version: 1,
      storage_session_id: 'storage-session',
      file_id: 'file-id',
    };
    const updateResult = await methods.updateSkillFileCodeEnvIds?.([
      { skillId: deploymentId, relativePath: 'references/guide.txt', codeEnvRef },
      { skillId: dbId, relativePath: 'references/db.txt', codeEnvRef },
    ]);

    expect(updateResult).toEqual({ matchedCount: 1, modifiedCount: 1 });
    expect(base.updateSkillFileCodeEnvIds).toHaveBeenCalledWith([
      { skillId: dbId, relativePath: 'references/db.txt', codeEnvRef },
    ]);
    expect(
      (await methods.getSkillFileByPath?.(deploymentId, 'references/guide.txt'))?.codeEnvRef,
    ).toEqual(codeEnvRef);
  });

  it('lets deployment skills shadow persisted skills with the same name', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, {
      skillsDir: 'config/skills',
      name: 'analysis-kit',
      alwaysApply: true,
    });
    await initializeDeploymentSkills({
      projectRoot: root,
      env: { [DEPLOYMENT_SKILLS_DIR_ENV]: 'config/skills' },
    });

    const deploymentId = getDeploymentSkillIds()[0];
    const dbId = new Types.ObjectId();
    const otherId = new Types.ObjectId();
    const dbAuthor = new Types.ObjectId();
    const shadowedSkill = {
      _id: dbId,
      name: 'analysis-kit',
      description: 'A persisted duplicate skill.',
      body: 'persisted duplicate body',
      author: dbAuthor,
      version: 9,
      fileCount: 0,
      updatedAt: new Date(Date.now() + 60_000),
    };
    const otherSkill = {
      _id: otherId,
      name: 'db-skill',
      description: 'A persisted non-duplicate skill.',
      body: 'persisted body',
      author: dbAuthor,
      version: 1,
      fileCount: 0,
      updatedAt: new Date(0),
    };
    const base: DeploymentSkillBaseMethods = {
      getSkillByName: jest.fn(async (name) => (name === shadowedSkill.name ? shadowedSkill : null)),
      listSkillsByAccess: jest.fn(async () => ({
        skills: [shadowedSkill, otherSkill],
        has_more: false,
        after: null,
      })),
      listAlwaysApplySkills: jest.fn(async () => ({
        skills: [
          {
            _id: dbId,
            name: shadowedSkill.name,
            body: shadowedSkill.body,
            author: dbAuthor,
            updatedAt: shadowedSkill.updatedAt,
          },
          {
            _id: otherId,
            name: 'db-always',
            body: 'db always',
            author: dbAuthor,
            updatedAt: otherSkill.updatedAt,
          },
        ],
        has_more: false,
        after: null,
      })),
    };

    const methods = createDeploymentSkillMethods(base);
    const mergedIds = mergeDeploymentSkillIds([dbId, otherId]);
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);

    const byName = await methods.getSkillByName?.(shadowedSkill.name, mergedIds, {
      preferUserInvocable: true,
    });
    expect(byName).toMatchObject({
      _id: deploymentId,
      name: shadowedSkill.name,
      source: 'deployment',
    });
    expect(base.getSkillByName).not.toHaveBeenCalled();

    const listed = await methods.listSkillsByAccess?.({
      accessibleIds: mergedIds,
      limit: 10,
    });
    expect(listed?.skills.map((skill) => [skill.name, skill._id.toString()]).sort()).toEqual([
      ['analysis-kit', deploymentId.toString()],
      ['db-skill', otherId.toString()],
    ]);

    await methods.listSkillsByAccess?.({
      accessibleIds: mergedIds,
      limit: 10,
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('persisted list skill row(s) shadowed'),
    );

    const alwaysApply = await methods.listAlwaysApplySkills?.({
      accessibleIds: mergedIds,
      limit: 10,
    });
    expect(alwaysApply?.skills.map((skill) => [skill.name, skill._id.toString()]).sort()).toEqual([
      ['analysis-kit', deploymentId.toString()],
      ['db-always', otherId.toString()],
    ]);

    await methods.listAlwaysApplySkills?.({
      accessibleIds: mergedIds,
      limit: 10,
    });
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('persisted always-apply skill row(s) shadowed'),
    );
    warnSpy.mockRestore();
  });

  it('preserves pagination when an always-apply DB page only contains shadowed skills', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, {
      skillsDir: 'config/skills',
      name: 'analysis-kit',
      alwaysApply: false,
    });
    await initializeDeploymentSkills({
      projectRoot: root,
      env: { [DEPLOYMENT_SKILLS_DIR_ENV]: 'config/skills' },
    });

    const dbId = new Types.ObjectId();
    const nextId = new Types.ObjectId();
    const dbAuthor = new Types.ObjectId();
    const shadowedUpdatedAt = new Date('2026-01-02T00:00:00.000Z');
    const shadowedSkill = {
      _id: dbId,
      name: 'analysis-kit',
      body: 'persisted duplicate body',
      author: dbAuthor,
    };
    const nextSkill = {
      _id: nextId,
      name: 'db-next',
      body: 'next persisted body',
      author: dbAuthor,
    };
    const shadowedCursor = encodeTestCursor({ _id: dbId, updatedAt: shadowedUpdatedAt });
    const base: DeploymentSkillBaseMethods = {
      listAlwaysApplySkills: jest.fn(async (params) => {
        if (params.cursor) {
          return {
            skills: [nextSkill],
            has_more: false,
            after: null,
          };
        }
        return {
          skills: [shadowedSkill],
          has_more: true,
          after: shadowedCursor,
        };
      }),
    };

    const methods = createDeploymentSkillMethods(base);
    const mergedIds = mergeDeploymentSkillIds([dbId, nextId]);
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);

    const first = await methods.listAlwaysApplySkills?.({
      accessibleIds: mergedIds,
      limit: 1,
    });
    expect(first?.skills).toEqual([]);
    expect(first?.has_more).toBe(true);
    expect(first?.after).toBe(shadowedCursor);

    const second = await methods.listAlwaysApplySkills?.({
      accessibleIds: mergedIds,
      limit: 1,
      cursor: first?.after,
    });
    expect(second?.skills.map((skill) => skill.name)).toEqual(['db-next']);
    expect(second?.has_more).toBe(false);
    expect(base.listAlwaysApplySkills).toHaveBeenNthCalledWith(2, {
      accessibleIds: [dbId, nextId],
      limit: 1,
      cursor: first?.after,
    });
    warnSpy.mockRestore();
  });

  it('waits to return older deployment rows until the DB page boundary advances', async () => {
    const root = await makeTempRoot();
    await writeDeploymentSkill(root, {
      skillsDir: 'config/skills',
      name: 'analysis-kit',
      alwaysApply: false,
    });
    await initializeDeploymentSkills({
      projectRoot: root,
      env: { [DEPLOYMENT_SKILLS_DIR_ENV]: 'config/skills' },
    });

    const hiddenId = new Types.ObjectId();
    const visibleId = new Types.ObjectId();
    const nextId = new Types.ObjectId();
    const dbAuthor = new Types.ObjectId();
    const hiddenSkill = {
      _id: hiddenId,
      name: 'analysis-kit',
      description: 'A persisted duplicate skill.',
      author: dbAuthor,
      version: 1,
      fileCount: 0,
      updatedAt: new Date('2026-12-03T00:00:00.000Z'),
    };
    const visibleSkill = {
      _id: visibleId,
      name: 'db-visible',
      description: 'A visible persisted skill.',
      author: dbAuthor,
      version: 1,
      fileCount: 0,
      updatedAt: new Date('2026-12-02T00:00:00.000Z'),
    };
    const nextSkill = {
      _id: nextId,
      name: 'db-next',
      description: 'The next persisted skill.',
      author: dbAuthor,
      version: 1,
      fileCount: 0,
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    };
    const visibleCursor = encodeTestCursor({
      _id: visibleId,
      updatedAt: visibleSkill.updatedAt,
    });
    const base: DeploymentSkillBaseMethods = {
      listSkillsByAccess: jest.fn(async (params) => {
        if (params.cursor) {
          return {
            skills: [nextSkill],
            has_more: false,
            after: null,
          };
        }
        return {
          skills: [hiddenSkill, visibleSkill],
          has_more: true,
          after: visibleCursor,
        };
      }),
    };

    const methods = createDeploymentSkillMethods(base);
    const mergedIds = mergeDeploymentSkillIds([hiddenId, visibleId, nextId]);
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);

    const first = await methods.listSkillsByAccess?.({
      accessibleIds: mergedIds,
      limit: 2,
    });
    expect(first?.skills.map((skill) => skill.name)).toEqual(['db-visible']);
    expect(first?.has_more).toBe(true);
    expect(first?.after).toBe(visibleCursor);

    const second = await methods.listSkillsByAccess?.({
      accessibleIds: mergedIds,
      limit: 2,
      cursor: first?.after,
    });
    expect(second?.skills.map((skill) => skill.name)).toEqual(['db-next', 'analysis-kit']);
    expect(second?.has_more).toBe(false);
    warnSpy.mockRestore();
  });
});
