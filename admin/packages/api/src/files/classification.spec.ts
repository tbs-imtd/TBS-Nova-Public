import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import {
  extractDocumentClassification,
  getChatClassificationForDocument,
  isBlockedDocumentClassification,
  normalizeDocumentClassification,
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
const cabinetConfig = {
  enabled: true,
  policies: [
    {
      id: 'cabinet_confidences',
      name: {
        en: 'Cabinet Confidences',
        fr: 'Documents confidentiels du Cabinet',
      },
      classification: 'secret' as const,
      chatClassification: 'protected_b' as const,
      access: true,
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
    }),
    destroy: async () => undefined,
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
    expect(getChatClassificationForDocument('protected_a')).toBe('protected_b');
    expect(getChatClassificationForDocument('protected_b')).toBe('protected_b');
    expect(getChatClassificationForDocument('unclassified')).toBe('unclassified');
  });

  it('blocks classifications above protected_b', () => {
    expect(isBlockedDocumentClassification('protected_c')).toBe(true);
    expect(isBlockedDocumentClassification('secret')).toBe(true);
    expect(isBlockedDocumentClassification('protected_b')).toBe(false);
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

  it('allows configured Cabinet Confidences labels and returns policy metadata', async () => {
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
        chatClassification: 'protected_b',
        classificationPolicyId: 'cabinet_confidences',
        classificationAccess: true,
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
    } finally {
      await cleanup();
    }
  });

  it('destroys a PDF loading task when parsing fails', async () => {
    const destroy = jest.fn(async () => undefined);
    (getDocument as jest.Mock).mockImplementationOnce(() => ({
      promise: Promise.reject(new Error('Invalid PDF fixture')),
      destroy,
    }));

    await expect(
      extractDocumentClassification({
        path: path.join(fixturesDir, 'Fake unclassified document.pdf'),
        mimetype: 'application/pdf',
        originalname: 'Fake unclassified document.pdf',
      }),
    ).rejects.toThrow('Invalid PDF fixture');
    expect(destroy).toHaveBeenCalledTimes(1);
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
