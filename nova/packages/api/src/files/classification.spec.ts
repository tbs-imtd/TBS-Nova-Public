import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DataClassification, DocumentClassification } from 'librechat-data-provider';

import type { TDocumentClassificationPolicy } from 'librechat-data-provider';
import {
  extractDocumentClassification,
  getChatClassificationForDocument,
  isBlockedDocumentClassification,
  normalizeDocumentClassification,
  resolveGeneratedFileClassification,
  stampOOXMLDocumentClassification,
  isStampableOOXMLFilename,
  buildGeneratedFileClassificationMetadata,
} from './classification';

jest.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: jest.fn(),
}));

const fixturesDir = path.resolve(__dirname, '../../../../docs/TestsDocuments');
const protectedAGuid = 'abcdef00-0000-4000-8000-000000000006';
const protectedBGuid = 'abcdef00-0000-4000-8000-000000000018';
const protectedBNoMarkingGuid = 'abcdef00-0000-4000-8000-000000000003';
const blockedGuid = 'abcdef00-0000-4000-8000-000000000016';
const unclassifiedGuid = 'abcdef00-0000-4000-8000-000000000005';
const unknownGuid = '11111111-2222-4333-8444-555555555555';
const customPropertiesRelationshipType =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties';
const cabinetConfig = {
  enabled: true,
  policies: [
    {
      id: 'cabinet_confidences',
      name: {
        en: 'Cabinet Confidences',
        fr: 'Documents confidentiels du Cabinet',
      },
      classification: DocumentClassification.secret,
      access: false,
      match: {
        type: 'msip' as const,
        guid: blockedGuid,
        tagSuffix: 'Enabled' as const,
        value: 'true',
      },
    },
  ],
};

const createMSIPProperties = (
  guid: string,
  properties: {
    enabled?: string;
    methodKey?: 'Method' | 'SetMethod';
    includeName?: boolean;
  } = {},
) => {
  const { enabled, methodKey = 'SetMethod', includeName = true } = properties;
  const prefix = `MSIP_Label_${guid}`;

  return Object.fromEntries(
    [
      enabled != null ? [`${prefix}_Enabled`, enabled] : null,
      [`${prefix}_SetDate`, '2026-04-08T15:38:31Z'],
      [methodKey === 'SetMethod' ? `${prefix}_SetMethod` : `${prefix}_Method`, 'Privileged'],
      includeName ? [`${prefix}_Name`, guid] : null,
      [`${prefix}_SiteId`, 'abcdef00-0000-4000-8000-000000000009'],
    ].filter((entry): entry is [string, string] => entry != null),
  );
};

const mockPdfMetadata = (custom: Record<string, string>) => {
  (getDocument as jest.Mock).mockReturnValue({
    promise: Promise.resolve({
      getMetadata: async () => ({
        info: {
          Custom: custom,
        },
        metadata: null,
      }),
      destroy: async () => undefined,
    }),
  });
};

const createOfficeFixtureWithCustomProperties = async (
  properties: Record<string, string>,
  filename = 'test.docx',
) => {
  const zip = new JSZip();
  zip.file('word/document.xml', '<w:document />');
  const customXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
${Object.entries(properties)
  .map(
    ([key, value], index) =>
      `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${
        index + 2
      }" name="${key}"><vt:lpwstr>${value}</vt:lpwstr></property>`,
  )
  .join('')}
</Properties>`;

  zip.file('docProps/custom.xml', customXml);

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nova-classification-'));
  const filePath = path.join(tempDir, filename);
  await fs.writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));

  return {
    filePath,
    cleanup: () => fs.rm(tempDir, { recursive: true, force: true }),
  };
};

const createRawFixture = async (content: string, filename = 'legacy.doc') => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nova-classification-'));
  const filePath = path.join(tempDir, filename);
  await fs.writeFile(filePath, content);

  return {
    filePath,
    cleanup: () => fs.rm(tempDir, { recursive: true, force: true }),
  };
};

describe('classification helpers', () => {
  it('normalizes supported classification labels', () => {
    expect(normalizeDocumentClassification('Protected A')).toBe('protected_a');
    expect(normalizeDocumentClassification('PROTECTED B / PROTÉGÉ B')).toBe('protected_b');
    expect(normalizeDocumentClassification('Protected C')).toBe('protected_c');
    expect(normalizeDocumentClassification('Confidential')).toBe('confidential');
    expect(normalizeDocumentClassification('Secret')).toBe('secret');
    expect(normalizeDocumentClassification('Top Secret')).toBe('top_secret');
    expect(normalizeDocumentClassification('Non classifié')).toBe('unclassified');
  });

  it('maps allowed document classifications to protected_b chat classification', () => {
    expect(getChatClassificationForDocument(DocumentClassification.protected_a)).toBe(
      'protected_b',
    );
    expect(getChatClassificationForDocument(DocumentClassification.protected_b)).toBe(
      'protected_b',
    );
    expect(getChatClassificationForDocument(DocumentClassification.unclassified)).toBe(
      'unclassified',
    );
  });

  it('blocks classifications above protected_b', () => {
    expect(isBlockedDocumentClassification(DocumentClassification.protected_c)).toBe(true);
    expect(isBlockedDocumentClassification(DocumentClassification.secret)).toBe(true);
    expect(isBlockedDocumentClassification(DocumentClassification.protected_b)).toBe(false);
  });
});

describe('extractDocumentClassification', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('extracts protected_a from the configured DOCX MSIP GUID', async () => {
    const result = await extractDocumentClassification({
      path: path.join(fixturesDir, 'Fake protected A document.docx'),
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      originalname: 'Fake protected A document.docx',
    });

    expect(result).toMatchObject({
      detectedClassification: 'protected_a',
      classificationSourceKey: `MSIP_Label_${protectedAGuid}_Enabled`,
      classificationRawValue: protectedAGuid,
      msipLabelGuid: protectedAGuid,
      msipLabelEnabled: true,
      hasMSIPMetadata: true,
      officeDocument: true,
    });
  });

  it('extracts protected_b from the configured DOCX MSIP GUID', async () => {
    const result = await extractDocumentClassification({
      path: path.join(fixturesDir, 'Fake protected b document for testing.docx'),
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      originalname: 'Fake protected b document for testing.docx',
    });

    expect(result).toMatchObject({
      detectedClassification: 'protected_b',
      classificationSourceKey: `MSIP_Label_${protectedBGuid}_Enabled`,
      classificationRawValue: protectedBGuid,
      msipLabelEnabled: true,
      officeDocument: true,
    });
  });

  it('extracts unclassified from the configured DOCX MSIP GUID', async () => {
    const result = await extractDocumentClassification({
      path: path.join(fixturesDir, 'Fake unclassified document.docx'),
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      originalname: 'Fake unclassified document.docx',
    });

    expect(result).toMatchObject({
      detectedClassification: 'unclassified',
      classificationRawValue: unclassifiedGuid,
      msipLabelGuid: unclassifiedGuid,
      officeDocument: true,
    });
  });

  it('returns missing metadata for Office documents without MSIP metadata', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties({
      IrrelevantProperty: 'Ignored value',
    });

    try {
      const result = await extractDocumentClassification({
        path: filePath,
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalname: 'missing-classification.docx',
      });

      expect(result).toEqual({
        hasMSIPMetadata: false,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });

  it('detects renamed OOXML Office files by package content', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties(
      createMSIPProperties(protectedBGuid, { enabled: 'true' }),
      'renamed.bin',
    );

    try {
      const result = await extractDocumentClassification({
        path: filePath,
        mimetype: 'application/octet-stream',
        originalname: 'renamed.bin',
      });

      expect(result).toMatchObject({
        detectedClassification: 'protected_b',
        msipLabelGuid: protectedBGuid,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });

  it('extracts MSIP metadata from legacy or email-style raw Office files', async () => {
    const { filePath, cleanup } = await createRawFixture(
      `MSIP_Label_${protectedBGuid}_Enabled=false\nMSIP_Label_${protectedBGuid}_Name=PROTECTED B`,
      'legacy.doc',
    );

    try {
      const result = await extractDocumentClassification({
        path: filePath,
        mimetype: 'application/msword',
        originalname: 'legacy.doc',
      });

      expect(result).toMatchObject({
        detectedClassification: 'protected_b',
        msipLabelGuid: protectedBGuid,
        msipLabelEnabled: false,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });

  it('respects disabled blocked labels as blocked classifications', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties(
      createMSIPProperties(blockedGuid, { enabled: 'false' }),
    );

    try {
      const result = await extractDocumentClassification({
        path: filePath,
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalname: 'blocked.docx',
      });

      expect(result).toMatchObject({
        detectedClassification: 'secret',
        classificationRawValue: blockedGuid,
        msipLabelGuid: blockedGuid,
        msipLabelEnabled: false,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });

  it('rejects configured Cabinet Confidences labels and returns policy metadata', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties(
      createMSIPProperties(blockedGuid, { enabled: 'true' }),
    );

    try {
      const result = await extractDocumentClassification(
        {
          path: filePath,
          mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          originalname: 'cabinet.docx',
        },
        { config: cabinetConfig },
      );

      expect(result).toMatchObject({
        detectedClassification: 'secret',
        classificationPolicyId: 'cabinet_confidences',
        classificationAccess: false,
        classificationRawValue: blockedGuid,
        msipLabelGuid: blockedGuid,
        msipLabelName: 'Cabinet Confidences',
        msipLabelEnabled: true,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });

  it('rejects configured labels when the expected MSIP tag value does not match', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties(
      createMSIPProperties(blockedGuid, { enabled: 'false' }),
    );

    try {
      const result = await extractDocumentClassification(
        {
          path: filePath,
          mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          originalname: 'cabinet-disabled.docx',
        },
        { config: cabinetConfig },
      );

      expect(result).toMatchObject({
        detectedClassification: 'secret',
        classificationPolicyId: 'cabinet_confidences',
        classificationAccess: false,
        msipLabelGuid: blockedGuid,
        msipLabelEnabled: false,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });

  it('returns unresolved metadata for unknown GUIDs', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties(
      createMSIPProperties(unknownGuid, { enabled: 'true' }),
    );

    try {
      const result = await extractDocumentClassification({
        path: filePath,
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalname: 'unknown-guid.docx',
      });

      expect(result).toMatchObject({
        detectedClassification: undefined,
        classificationRawValue: unknownGuid,
        msipLabelGuid: unknownGuid,
        msipLabelEnabled: true,
        unrecognizedLabel: true,
        officeDocument: true,
      });
      expect(result.unrecognizedLabelAdmitted).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  it('applies non-Office PDF MSIP metadata when present', async () => {
    mockPdfMetadata(createMSIPProperties(protectedBNoMarkingGuid, { enabled: 'true' }));

    const result = await extractDocumentClassification({
      path: path.join(fixturesDir, 'Fake protected b document for testing.pdf'),
      mimetype: 'application/pdf',
      originalname: 'Fake protected b document for testing.pdf',
    });

    expect(result).toMatchObject({
      detectedClassification: 'protected_b',
      classificationRawValue: protectedBNoMarkingGuid,
      msipLabelGuid: protectedBNoMarkingGuid,
      hasMSIPMetadata: true,
    });
  });

  it('allows non-Office PDFs without MSIP metadata to remain undisplayed', async () => {
    mockPdfMetadata({});

    const result = await extractDocumentClassification({
      path: path.join(fixturesDir, 'Fake unclassified document.pdf'),
      mimetype: 'application/pdf',
      originalname: 'Fake unclassified document.pdf',
    });

    expect(result).toEqual({
      hasMSIPMetadata: false,
    });
  });

  describe('PDFs carrying an unrecognised label', () => {
    const pdf = {
      path: path.join(fixturesDir, 'Fake unclassified document.pdf'),
      mimetype: 'application/pdf',
      originalname: 'other-tenant.pdf',
    };

    it('admits the PDF as unlabelled and keeps the label for the audit record', async () => {
      mockPdfMetadata(createMSIPProperties(unknownGuid, { enabled: 'true' }));

      const result = await extractDocumentClassification(pdf);

      expect(result).toMatchObject({
        classificationRawValue: unknownGuid,
        msipLabelGuid: unknownGuid,
        msipLabelEnabled: true,
        unrecognizedLabel: true,
        unrecognizedLabelAdmitted: true,
        hasMSIPMetadata: true,
      });
      expect(result.detectedClassification).toBeUndefined();
      expect(result.classificationAccess).toBeUndefined();
    });

    it('still rejects when a recognised blocking label is on the same PDF', async () => {
      mockPdfMetadata({
        ...createMSIPProperties(unknownGuid, { enabled: 'true' }),
        ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
      });

      const result = await extractDocumentClassification(pdf);

      expect(result).toMatchObject({ msipLabelGuid: blockedGuid, classificationAccess: false });
      expect(result.unrecognizedLabelAdmitted).toBeUndefined();
    });

    it('lets a recognised label on the same PDF decide the classification', async () => {
      mockPdfMetadata({
        ...createMSIPProperties(unknownGuid, { enabled: 'true' }),
        ...createMSIPProperties(protectedBGuid, { enabled: 'true' }),
      });

      const result = await extractDocumentClassification(pdf);

      expect(result).toMatchObject({
        msipLabelGuid: protectedBGuid,
        detectedClassification: 'protected_b',
      });
      expect(result.unrecognizedLabelAdmitted).toBeUndefined();
    });

    it('never lets an admitted caveat hide the unrecognised label', async () => {
      mockPdfMetadata({
        ...createMSIPProperties(unknownGuid, { enabled: 'true' }),
        ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
      });

      const result = await extractDocumentClassification(pdf, { protectedBCaveatsEnabled: true });

      expect(result).toMatchObject({ msipLabelGuid: unknownGuid, unrecognizedLabel: true });
      expect(result.detectedClassification).toBeUndefined();
      expect(result.unrecognizedLabelAdmitted).toBeUndefined();
    });
  });

  it('uses blocked labels before allowed labels when multiple GUIDs exist', async () => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties({
      ...createMSIPProperties(protectedBGuid, { enabled: 'true' }),
      ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
    });

    try {
      const result = await extractDocumentClassification({
        path: filePath,
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalname: 'multiple-guids.docx',
      });

      expect(result).toMatchObject({
        detectedClassification: 'secret',
        classificationRawValue: blockedGuid,
        msipLabelGuid: blockedGuid,
        officeDocument: true,
      });
    } finally {
      await cleanup();
    }
  });
});

describe('Protected B caveat switch', () => {
  const secretGuid = 'abcdef00-0000-4000-8000-000000000019';
  const yamlGuid = '22222222-3333-4444-8555-666666666666';
  const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const configuredPolicy = (
    guid: string,
    overrides: Partial<TDocumentClassificationPolicy> = {},
  ): TDocumentClassificationPolicy => ({
    id: 'cabinet_review',
    name: { en: 'Cabinet Review', fr: 'Examen du Cabinet' },
    classification: DocumentClassification.secret,
    access: false,
    match: { type: 'msip', guid, tagSuffix: 'Enabled', value: 'true' },
    ...overrides,
  });

  const classify = async (
    properties: Record<string, string>,
    options: Parameters<typeof extractDocumentClassification>[1] = {},
  ) => {
    const { filePath, cleanup } = await createOfficeFixtureWithCustomProperties(properties);
    try {
      return await extractDocumentClassification(
        { path: filePath, mimetype: docxMime, originalname: 'caveat.docx' },
        options,
      );
    } finally {
      await cleanup();
    }
  };

  it.each([
    [blockedGuid, 'cabinet_confidences', 'Cabinet Confidences'],
    [
      'abcdef00-0000-4000-8000-000000000008',
      'solicitor_client_privilege',
      'Solicitor-Client Privilege',
    ],
    ['abcdef00-0000-4000-8000-000000000013', 'litigation_privilege', 'Litigation Privilege'],
    ['abcdef00-0000-4000-8000-000000000010', 'negotiations_confidence', 'Negotiations Confidence'],
  ])(
    'admits active caveat %s as Protected B only while the switch is on',
    async (guid, id, name) => {
      const properties = createMSIPProperties(guid, { enabled: 'true' });
      const identity = {
        classificationPolicyId: id,
        msipLabelGuid: guid.toLowerCase(),
        msipLabelName: name,
      };

      expect(await classify(properties)).toMatchObject({
        ...identity,
        detectedClassification: 'secret',
        classificationAccess: false,
      });
      expect(await classify(properties, { protectedBCaveatsEnabled: false })).toMatchObject({
        detectedClassification: 'secret',
        classificationAccess: false,
      });
      expect(await classify(properties, { protectedBCaveatsEnabled: true })).toMatchObject({
        ...identity,
        detectedClassification: 'protected_b',
        chatClassification: 'protected_b',
        classificationAccess: true,
        classificationSourceKey: `MSIP_Label_${guid}_Enabled`,
      });
    },
  );

  it('overrides a YAML caveat policy by GUID only while the switch is on', async () => {
    const config = { enabled: true, policies: [configuredPolicy(blockedGuid, { priority: 100 })] };
    const properties = createMSIPProperties(blockedGuid, { enabled: 'true' });
    const identity = { classificationPolicyId: 'cabinet_review', msipLabelName: 'Cabinet Review' };

    expect(await classify(properties, { config })).toMatchObject({
      ...identity,
      detectedClassification: 'secret',
      classificationAccess: false,
    });
    expect(await classify(properties, { config, protectedBCaveatsEnabled: true })).toMatchObject({
      ...identity,
      detectedClassification: 'protected_b',
      chatClassification: 'protected_b',
      classificationAccess: true,
    });
  });

  it('keeps inactive caveat labels fail-closed while the switch is on', async () => {
    const properties = createMSIPProperties(blockedGuid, { enabled: 'false' });
    const rejected = {
      detectedClassification: 'secret',
      classificationAccess: false,
      msipLabelGuid: blockedGuid,
      msipLabelEnabled: false,
    };

    expect(await classify(properties, { protectedBCaveatsEnabled: true })).toMatchObject(rejected);
    expect(
      await classify(properties, { config: cabinetConfig, protectedBCaveatsEnabled: true }),
    ).toMatchObject(rejected);
  });

  it.each([
    ['a valueless YAML Enabled match', { tagSuffix: 'Enabled' as const }, 'false'],
    ['a YAML Name match', { tagSuffix: 'Name' as const }, 'false'],
    ['a YAML Name match without an Enabled tag', { tagSuffix: 'Name' as const }, undefined],
    ['the built-in policy without an Enabled tag', undefined, undefined],
  ])(
    'keeps a caveat fail-closed under %s unless Enabled is true',
    async (_case, match, enabled) => {
      const config = match
        ? {
            enabled: true,
            policies: [
              configuredPolicy(blockedGuid, {
                match: { type: 'msip', guid: blockedGuid, ...match },
              }),
            ],
          }
        : undefined;

      expect(
        await classify(createMSIPProperties(blockedGuid, { enabled }), {
          config,
          protectedBCaveatsEnabled: true,
        }),
      ).toMatchObject({
        detectedClassification: 'secret',
        classificationAccess: false,
        msipLabelGuid: blockedGuid,
        msipLabelEnabled: enabled == null ? undefined : false,
      });
    },
  );

  it('rejects a caveat with an unrecognised label as unresolved only while the switch is on', async () => {
    const properties = {
      ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
      ...createMSIPProperties(unknownGuid, { enabled: 'true' }),
    };

    expect(await classify(properties)).toMatchObject({
      detectedClassification: 'secret',
      classificationAccess: false,
      classificationPolicyId: 'cabinet_confidences',
      msipLabelGuid: blockedGuid,
    });
    const result = await classify(properties, { protectedBCaveatsEnabled: true });
    expect(result).toMatchObject({
      classificationRawValue: unknownGuid,
      msipLabelGuid: unknownGuid,
      unrecognizedLabel: true,
    });
    expect(result.detectedClassification).toBeUndefined();
    expect(result.classificationAccess).toBeUndefined();
  });

  it('applies the switch to caveat labels in PDF metadata', async () => {
    const pdf = {
      path: path.join(fixturesDir, 'Fake protected b document for testing.pdf'),
      mimetype: 'application/pdf',
      originalname: 'caveat.pdf',
    };
    mockPdfMetadata(createMSIPProperties(blockedGuid, { enabled: 'true' }));

    expect(await extractDocumentClassification(pdf)).toMatchObject({
      detectedClassification: 'secret',
      classificationAccess: false,
      msipLabelGuid: blockedGuid,
    });
    expect(
      await extractDocumentClassification(pdf, { protectedBCaveatsEnabled: true }),
    ).toMatchObject({
      detectedClassification: 'protected_b',
      chatClassification: 'protected_b',
      classificationAccess: true,
      classificationPolicyId: 'cabinet_confidences',
      msipLabelGuid: blockedGuid,
    });
  });

  it('selects a blocking label over an admitted caveat regardless of priority', async () => {
    const config = {
      enabled: true,
      policies: [
        configuredPolicy(blockedGuid, { priority: 100 }),
        configuredPolicy(secretGuid, {
          id: 'secret',
          name: { en: 'Secret', fr: 'Secret' },
          priority: -10,
        }),
      ],
    };
    const result = await classify(
      {
        ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
        ...createMSIPProperties(secretGuid, { enabled: 'true' }),
      },
      { config, protectedBCaveatsEnabled: true },
    );

    expect(result).toMatchObject({
      detectedClassification: 'secret',
      classificationPolicyId: 'secret',
      classificationAccess: false,
      msipLabelGuid: secretGuid,
    });
  });

  it.each([
    [DocumentClassification.protected_c, true, DataClassification.protected_b],
    [DocumentClassification.protected_c, true, undefined],
    [DocumentClassification.confidential, true, undefined],
    [DocumentClassification.protected_a, false, DataClassification.protected_b],
    [DocumentClassification.protected_b, false, DataClassification.protected_b],
  ])(
    'rejects a caveat beside a YAML %s label configured with access %p (chat %p)',
    async (classification, access, chatClassification) => {
      const config = {
        enabled: true,
        policies: [
          configuredPolicy(yamlGuid, {
            id: `yaml_${classification}`,
            name: { en: 'YAML label', fr: 'Étiquette YAML' },
            classification,
            chatClassification,
            access,
            priority: -10,
          }),
        ],
      };
      const result = await classify(
        {
          ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
          ...createMSIPProperties(yamlGuid, { enabled: 'true' }),
        },
        { config, protectedBCaveatsEnabled: true },
      );

      // Caveated content above Protected B has no workflow, even when YAML admits the label alone.
      expect(result).toMatchObject({
        detectedClassification: classification,
        classificationPolicyId: `yaml_${classification}`,
        classificationAccess: false,
        msipLabelGuid: yamlGuid,
      });
    },
  );

  it.each([
    ['false then true', ['false', 'true']],
    ['true then false', ['true', 'false']],
  ])(
    'keeps a caveat fail-closed when its Enabled entries conflict (%s)',
    async (_order, [first, second]) => {
      const result = await classify(
        {
          [`MSIP_Label_${blockedGuid}_Enabled`]: first,
          [`MSIP_Label_${blockedGuid.toUpperCase()}_Enabled`]: second,
        },
        { protectedBCaveatsEnabled: true },
      );

      expect(result).toMatchObject({
        detectedClassification: 'secret',
        classificationAccess: false,
        msipLabelGuid: blockedGuid,
      });
    },
  );

  it.each([
    ['Protected A', protectedAGuid],
    ['Unclassified', unclassifiedGuid],
  ])('reports the caveat when it accompanies a built-in %s label', async (_label, guid) => {
    const result = await classify(
      {
        ...createMSIPProperties(guid, { enabled: 'true' }),
        ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
      },
      { protectedBCaveatsEnabled: true },
    );

    expect(result).toMatchObject({
      detectedClassification: 'protected_b',
      chatClassification: 'protected_b',
      classificationAccess: true,
      classificationPolicyId: 'cabinet_confidences',
      msipLabelGuid: blockedGuid,
    });
  });

  it('reports the caveat when it accompanies a higher-priority Protected B label', async () => {
    const config = {
      enabled: true,
      policies: [
        configuredPolicy(protectedBGuid, {
          id: 'protected_b',
          name: { en: 'Protected B', fr: 'Protégé B' },
          classification: DocumentClassification.protected_b,
          chatClassification: DataClassification.protected_b,
          access: true,
          priority: 50,
        }),
      ],
    };
    const result = await classify(
      {
        ...createMSIPProperties(protectedBGuid, { enabled: 'true' }),
        ...createMSIPProperties(blockedGuid, { enabled: 'true' }),
      },
      { config, protectedBCaveatsEnabled: true },
    );

    expect(result).toMatchObject({
      detectedClassification: 'protected_b',
      chatClassification: 'protected_b',
      classificationAccess: true,
      classificationPolicyId: 'cabinet_confidences',
      msipLabelGuid: blockedGuid,
      msipLabelName: 'Cabinet Confidences',
    });
  });

  it('does not treat a non-caveat GUID as a caveat because of its policy id', async () => {
    const config = {
      enabled: true,
      policies: [configuredPolicy(unknownGuid, { id: 'cabinet_confidences' })],
    };
    const result = await classify(createMSIPProperties(unknownGuid, { enabled: 'true' }), {
      config,
      protectedBCaveatsEnabled: true,
    });

    expect(result).toMatchObject({
      detectedClassification: 'secret',
      classificationPolicyId: 'cabinet_confidences',
      classificationAccess: false,
    });
  });

  it('never stamps generated files with a caveat label, even when YAML allows one', () => {
    const config = {
      enabled: true,
      policies: [
        configuredPolicy(blockedGuid, {
          classification: DocumentClassification.protected_b,
          chatClassification: DataClassification.protected_b,
          access: true,
          priority: 100,
        }),
      ],
    };

    expect(
      resolveGeneratedFileClassification('protected_b', { config, protectedBCaveatsEnabled: true }),
    ).toMatchObject({
      detectedClassification: 'protected_b',
      classificationPolicyId: 'protected_b',
      msipLabelGuid: protectedBGuid,
    });
  });
});

describe('generated file classification', () => {
  it('resolves unclassified and protected_b conversation classifications', () => {
    expect(resolveGeneratedFileClassification('unclassified')).toMatchObject({
      detectedClassification: 'unclassified',
      chatClassification: 'unclassified',
      msipLabelGuid: unclassifiedGuid,
      classificationInheritedFrom: 'conversation',
      classificationAccess: true,
    });

    expect(resolveGeneratedFileClassification('protected_b')).toMatchObject({
      detectedClassification: 'protected_b',
      chatClassification: 'protected_b',
      msipLabelGuid: protectedBGuid,
      classificationInheritedFrom: 'conversation',
      classificationAccess: true,
    });

    expect(resolveGeneratedFileClassification(null)).toMatchObject({
      detectedClassification: 'unclassified',
      chatClassification: 'unclassified',
    });
  });

  it('builds metadata suitable for File.metadata persistence', () => {
    const classification = resolveGeneratedFileClassification('protected_b');
    expect(buildGeneratedFileClassificationMetadata(classification)).toMatchObject({
      detectedClassification: 'protected_b',
      chatClassification: 'protected_b',
      msipLabelGuid: protectedBGuid,
      classificationInheritedFrom: 'conversation',
    });
  });

  it('identifies stampable OOXML filenames', () => {
    expect(isStampableOOXMLFilename('report.docx')).toBe(true);
    expect(isStampableOOXMLFilename('deck.pptx')).toBe(true);
    expect(isStampableOOXMLFilename('sheet.xlsx')).toBe(true);
    expect(isStampableOOXMLFilename('notes.txt')).toBe(false);
    expect(isStampableOOXMLFilename('legacy.doc')).toBe(false);
  });

  it('stamps MSIP labels into OOXML bytes that round-trip through extraction', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document />');
    zip.file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    );
    zip.file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    );

    const unlabeled = Buffer.from(
      await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
    );
    const classification = resolveGeneratedFileClassification('protected_b');
    const stamped = await stampOOXMLDocumentClassification(unlabeled, classification);

    const tempPath = path.join(os.tmpdir(), `generated-stamp-${Date.now()}.docx`);
    await fs.writeFile(tempPath, stamped);

    try {
      const extracted = await extractDocumentClassification({
        path: tempPath,
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalname: 'generated.docx',
      });

      expect(extracted).toMatchObject({
        detectedClassification: 'protected_b',
        chatClassification: 'protected_b',
        msipLabelGuid: protectedBGuid,
        officeDocument: true,
        hasMSIPMetadata: true,
      });
    } finally {
      await fs.unlink(tempPath).catch(() => undefined);
    }
  });

  it('does not mistake a URL containing the relationship type for an exact match', async () => {
    const zip = new JSZip();
    zip.file('ppt/presentation.xml', '<p:presentation />');
    zip.file(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    );
    zip.file(
      '_rels/.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="https://example.invalid/${customPropertiesRelationshipType}" Target="malicious.xml"/>
</Relationships>`,
    );

    const unlabeled = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const classification = resolveGeneratedFileClassification('unclassified');
    const stamped = await stampOOXMLDocumentClassification(unlabeled, classification);
    const stampedZip = await JSZip.loadAsync(stamped);
    const relationshipsXml = await stampedZip.file('_rels/.rels')?.async('string');

    expect(relationshipsXml).toContain(`Type="${customPropertiesRelationshipType}"`);
    expect(relationshipsXml?.match(/<Relationship\b/g)).toHaveLength(2);
  });
});
