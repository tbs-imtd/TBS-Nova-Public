/**
 * Upload classification gate exercised with the real MSIP classifier: the Admin Center caveat
 * switch (`ProtectedBConfig.cabinetConfidenceCaveatEnabled`) admits caveat-labelled files as
 * Protected B, while the Protected B context checks stay unchanged.
 */
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const fs = require('fs/promises');
const { stampOOXMLDocumentClassification } = require('@librechat/api');
const { EModelEndpoint, EToolResources } = require('librechat-data-provider');

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { warn: jest.fn(), debug: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ getDocument: jest.fn() }));

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn() })),
}));

jest.mock('~/server/services/Files/images', () => ({
  convertImage: jest.fn(),
  resizeAndConvert: jest.fn(),
  resizeImageBuffer: jest.fn(),
}));

jest.mock('~/server/controllers/assistants/v2', () => ({
  addResourceFileId: jest.fn(),
  deleteResourceFileId: jest.fn(),
}));

jest.mock('~/server/controllers/assistants/helpers', () => ({ getOpenAIClient: jest.fn() }));
jest.mock('~/server/services/Tools/credentials', () => ({ loadAuthValues: jest.fn() }));
jest.mock('~/server/utils/getFileStrategy', () => ({ getFileStrategy: jest.fn(() => 'local') }));
jest.mock('~/server/services/Config', () => ({
  checkCapability: jest.fn().mockResolvedValue(true),
}));
jest.mock('~/server/utils/queue', () => ({ LB_QueueAsyncCall: jest.fn() }));
jest.mock('~/server/utils', () => ({ determineFileType: jest.fn() }));
jest.mock('./strategies', () => ({ getStrategyFunctions: jest.fn() }));
jest.mock('./retention', () => ({ getRetentionExpiry: jest.fn().mockResolvedValue({}) }));
jest.mock('./Audio/STTService', () => ({ STTService: { getInstance: jest.fn() } }));
jest.mock('./Outlook/process', () => ({
  isOutlookMsgFile: jest.fn(() => false),
  processOutlookMsgAgentUpload: jest.fn(),
  processOutlookMsgFileSearchUpload: jest.fn(),
}));

jest.mock('~/server/services/ProtectedBService', () => ({
  getProtectedBConfig: jest.fn(),
  getClassificationPolicy: jest.fn((config, classification) => config.policies[classification]),
  isProtectedBClassification: jest.fn((value) => value === 'protected_b'),
  getClassificationPoliciesConfig: jest.fn(),
  resolveConversationClassificationState: jest.fn(),
}));

jest.mock('~/models', () => ({
  getConvo: jest.fn().mockResolvedValue(null),
  getAgent: jest.fn().mockResolvedValue({ id: 'agent-abc' }),
  createFile: jest.fn(async (file) => file),
  updateAgent: jest.fn().mockResolvedValue({}),
}));

const {
  getProtectedBConfig,
  getClassificationPoliciesConfig,
  resolveConversationClassificationState,
} = require('~/server/services/ProtectedBService');
const { getOpenAIClient } = require('~/server/controllers/assistants/helpers');
const { processFileUpload, processAgentFileUpload } = require('./process');
const { getDocument } = require('pdfjs-dist/legacy/build/pdf.mjs');
const { getStrategyFunctions } = require('./strategies');
const db = require('~/models');

const CABINET_GUID = 'abcdef00-0000-4000-8000-000000000016';
const SECRET_GUID = 'abcdef00-0000-4000-8000-000000000019';
const UNKNOWN_GUID = '11111111-2222-4333-8444-555555555555';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** DOCX carrying several active MSIP labels; stamping keeps only one label per file. */
const createMultiLabelDocx = async (filePath, guids) => {
  const zip = new JSZip();
  zip.file('word/document.xml', '<w:document />');
  const properties = guids
    .map(
      (guid, index) =>
        `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${index + 2}" ` +
        `name="MSIP_Label_${guid}_Enabled"><vt:lpwstr>true</vt:lpwstr></property>`,
    )
    .join('');
  zip.file(
    'docProps/custom.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" ' +
      'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      `${properties}</Properties>`,
  );
  await fs.writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  return filePath;
};

/** pdf.js cannot load under this runner, so a PDF's labels come from its mocked metadata. */
const mockPdfLabels = (guids) => {
  const Custom = Object.fromEntries(guids.map((guid) => [`MSIP_Label_${guid}_Enabled`, 'true']));
  getDocument.mockReturnValue({
    promise: Promise.resolve({
      getMetadata: async () => ({ info: { Custom }, metadata: null }),
      destroy: async () => undefined,
    }),
  });
};

describe('processAgentFileUpload Protected B caveat switch', () => {
  let tempDir;
  let docxPath;
  let cabinetSecretPath;
  let cabinetUnknownPath;
  let pdfPath;
  let unknownDocxPath;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nova-caveat-upload-'));
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document />');
    const unlabelled = await zip.generateAsync({ type: 'nodebuffer' });
    const labelled = await stampOOXMLDocumentClassification(unlabelled, {
      msipLabelGuid: CABINET_GUID,
      msipLabelName: 'Cabinet Confidences',
    });
    docxPath = path.join(tempDir, 'cabinet.docx');
    await fs.writeFile(docxPath, labelled);
    cabinetSecretPath = await createMultiLabelDocx(path.join(tempDir, 'cabinet-secret.docx'), [
      CABINET_GUID,
      SECRET_GUID,
    ]);
    cabinetUnknownPath = await createMultiLabelDocx(path.join(tempDir, 'cabinet-unknown.docx'), [
      CABINET_GUID,
      UNKNOWN_GUID,
    ]);
    unknownDocxPath = await createMultiLabelDocx(path.join(tempDir, 'unknown.docx'), [
      UNKNOWN_GUID,
    ]);
    pdfPath = path.join(tempDir, 'labelled.pdf');
    await fs.writeFile(pdfPath, '%PDF-1.4\n');
  });

  afterAll(() => fs.rm(tempDir, { recursive: true, force: true }));

  beforeEach(() => {
    getStrategyFunctions.mockReturnValue({
      handleFileUpload: jest.fn().mockResolvedValue({
        text: 'extracted text',
        bytes: 14,
        filepath: '/uploads/user-123/cabinet.docx',
      }),
    });
  });

  const configure = ({ caveats, protectedBEnabled = true, context = 'protected_b' }) => {
    const protectedB = { enabled: protectedBEnabled };
    getClassificationPoliciesConfig.mockResolvedValue({
      policies: { protected_b: protectedB },
      cabinetConfidenceCaveatEnabled: caveats,
    });
    getProtectedBConfig.mockResolvedValue(protectedB);
    resolveConversationClassificationState.mockReturnValue({ dataClassification: context });
  };

  const makeRes = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

  const buildReq = (filePath = docxPath) => ({
    user: { id: 'user-123', tenantId: 'tenant-a' },
    file: {
      path: filePath,
      originalname: path.basename(filePath),
      filename: 'cabinet-uuid.docx',
      mimetype: filePath.endsWith('.pdf') ? 'application/pdf' : DOCX_MIME,
      size: 1024,
    },
    body: { model: 'gpt-4o' },
    config: { fileConfig: {}, fileStrategy: 'local', ocr: null },
  });

  const upload = ({ res = makeRes(), metadata, filePath } = {}) =>
    processAgentFileUpload({
      req: buildReq(filePath),
      res,
      metadata: metadata ?? {
        agent_id: 'agent-abc',
        tool_resource: EToolResources.context,
        file_id: 'file-uuid-123',
      },
    });

  const caveatMetadata = {
    detectedClassification: 'protected_b',
    chatClassification: 'protected_b',
    classificationAccess: true,
    classificationPolicyId: 'cabinet_confidences',
    msipLabelGuid: CABINET_GUID,
    msipLabelName: 'Cabinet Confidences',
    msipLabelEnabled: true,
  };

  test('accepts a caveat file in an approved Protected B context with caveat metadata', async () => {
    configure({ caveats: true });
    const res = makeRes();

    await upload({ res });

    expect(getClassificationPoliciesConfig).toHaveBeenCalledTimes(1);
    expect(db.createFile).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining(caveatMetadata) }),
      true,
    );
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining(caveatMetadata));
  });

  test('accepts a caveat message attachment that promotes the chat to Protected B', async () => {
    configure({ caveats: true, context: 'unclassified' });
    const res = makeRes();

    await upload({ res, metadata: { message_file: true, file_id: 'file-uuid-123' } });

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining(caveatMetadata));
  });

  test.each([false, undefined, 'true'])(
    'rejects a caveat file as blocked when the switch is %p',
    async (caveats) => {
      configure({ caveats });

      await expect(upload()).rejects.toMatchObject({
        error: 'upload_document_classification_blocked',
        detectedClassification: 'secret',
        classificationAccess: false,
        classificationPolicyId: 'cabinet_confidences',
        msipLabelGuid: CABINET_GUID,
      });
      expect(getStrategyFunctions).not.toHaveBeenCalled();
      expect(db.createFile).not.toHaveBeenCalled();
    },
  );

  test('rejects a caveat file while Protected B is disabled', async () => {
    configure({ caveats: true, protectedBEnabled: false });

    await expect(upload()).rejects.toMatchObject({
      error: 'upload_document_classification_protected_b_disabled',
      classificationPolicyId: 'cabinet_confidences',
    });
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test('rejects a caveat agent file outside an approved Protected B context', async () => {
    configure({ caveats: true, context: 'unclassified' });

    await expect(upload()).rejects.toMatchObject({
      error: 'upload_document_classification_context_not_allowed',
      classificationPolicyId: 'cabinet_confidences',
    });
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test.each([
    ['protected_b', false],
    ['unclassified', true],
  ])(
    'rejects a caveat file on the assistants surface in a %s chat (message attachment: %p)',
    async (context, messageFile) => {
      configure({ caveats: true, context });
      getOpenAIClient.mockResolvedValue({ openai: {} });
      const handleFileUpload = jest.fn();
      getStrategyFunctions.mockReturnValue({ handleFileUpload });

      await expect(
        processFileUpload({
          req: buildReq(),
          res: makeRes(),
          metadata: {
            endpoint: EModelEndpoint.assistants,
            assistant_id: 'asst_abc',
            file_id: 'file-uuid-123',
            ...(messageFile ? { message_file: true } : {}),
          },
        }),
      ).rejects.toMatchObject({
        error: 'upload_document_classification_context_not_allowed',
        detectedClassification: 'protected_b',
        classificationPolicyId: 'cabinet_confidences',
      });
      expect(handleFileUpload).not.toHaveBeenCalled();
      expect(db.createFile).not.toHaveBeenCalled();
    },
  );

  test('rejects a caveat file that also carries a Secret label as blocked', async () => {
    configure({ caveats: true });

    await expect(upload({ filePath: cabinetSecretPath })).rejects.toMatchObject({
      error: 'upload_document_classification_blocked',
      detectedClassification: 'secret',
      classificationAccess: false,
      classificationPolicyId: 'secret',
      msipLabelGuid: SECRET_GUID,
    });
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test('rejects a caveat file that also carries an unrecognised label as unresolved', async () => {
    configure({ caveats: true });

    await expect(upload({ filePath: cabinetUnknownPath })).rejects.toMatchObject({
      error: 'upload_document_classification_unresolved',
      msipLabelGuid: UNKNOWN_GUID,
      unrecognizedLabel: true,
    });
    expect(getStrategyFunctions).not.toHaveBeenCalled();
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test('admits a PDF whose only label is unrecognised and records the label', async () => {
    configure({ caveats: false, context: 'unclassified' });
    const res = makeRes();
    const unknownLabelMetadata = { msipLabelGuid: UNKNOWN_GUID, unrecognizedLabel: true };

    mockPdfLabels([UNKNOWN_GUID]);

    await upload({ res, filePath: pdfPath });

    expect(db.createFile).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining(unknownLabelMetadata) }),
      true,
    );
    const response = res.json.mock.calls[0][0];
    expect(response).toMatchObject(unknownLabelMetadata);
    expect(response.detectedClassification).toBeUndefined();
    expect(response.chatClassification).toBeUndefined();
  });

  test('still rejects an Office document whose only label is unrecognised', async () => {
    configure({ caveats: false, context: 'unclassified' });

    await expect(upload({ filePath: unknownDocxPath })).rejects.toMatchObject({
      error: 'upload_document_classification_unresolved',
      msipLabelGuid: UNKNOWN_GUID,
      unrecognizedLabel: true,
    });
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test('rejects a PDF carrying an unrecognised label and a Secret label as blocked', async () => {
    configure({ caveats: false, context: 'unclassified' });
    mockPdfLabels([UNKNOWN_GUID, SECRET_GUID]);

    await expect(upload({ filePath: pdfPath })).rejects.toMatchObject({
      error: 'upload_document_classification_blocked',
      detectedClassification: 'secret',
      msipLabelGuid: SECRET_GUID,
    });
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test('rejects a caveat PDF that also carries an unrecognised label as unresolved', async () => {
    configure({ caveats: true });
    mockPdfLabels([CABINET_GUID, UNKNOWN_GUID]);

    await expect(upload({ filePath: pdfPath })).rejects.toMatchObject({
      error: 'upload_document_classification_unresolved',
      msipLabelGuid: UNKNOWN_GUID,
      unrecognizedLabel: true,
    });
    expect(db.createFile).not.toHaveBeenCalled();
  });

  test('fails the upload when the caveat switch cannot be read', async () => {
    configure({ caveats: true });
    getClassificationPoliciesConfig.mockRejectedValue(new Error('Synthetic config read failure'));

    await expect(upload()).rejects.toThrow('Synthetic config read failure');
    expect(getStrategyFunctions).not.toHaveBeenCalled();
    expect(db.createFile).not.toHaveBeenCalled();
  });
});
