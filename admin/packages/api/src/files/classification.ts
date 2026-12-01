import fs from 'fs/promises';
import path from 'path';
import { DataClassification, DocumentClassification } from 'librechat-data-provider';

import type { TDocumentClassificationConfig } from 'librechat-data-provider';
import type { FileObject } from '~/types/files';

const OFFICE_EXTENSIONS = new Set([
  '.doc',
  '.docm',
  '.docx',
  '.dot',
  '.dotm',
  '.dotx',
  '.xls',
  '.xlsb',
  '.xlsm',
  '.xlsx',
  '.xlt',
  '.xltm',
  '.xltx',
  '.xla',
  '.xlam',
  '.ppt',
  '.pptm',
  '.pptx',
  '.pot',
  '.potm',
  '.potx',
  '.pps',
  '.ppsm',
  '.ppsx',
  '.sldm',
  '.sldx',
  '.ppa',
  '.ppam',
  '.accdb',
  '.accde',
  '.accdr',
  '.accdt',
  '.msg',
  '.oft',
  '.one',
  '.pub',
]);
const OOXML_OFFICE_EXTENSIONS = new Set([
  '.docm',
  '.docx',
  '.dotm',
  '.dotx',
  '.xlsb',
  '.xlsm',
  '.xlsx',
  '.xltm',
  '.xltx',
  '.xlam',
  '.pptm',
  '.pptx',
  '.potm',
  '.potx',
  '.ppam',
  '.ppsm',
  '.ppsx',
  '.sldm',
  '.sldx',
]);
const SHARED_OFFICE_EXPORT_EXTENSIONS = new Set([
  '.csv',
  '.htm',
  '.html',
  '.mht',
  '.mhtml',
  '.pdf',
  '.rtf',
  '.txt',
  '.xml',
  '.xps',
]);
const BLOCKED_DOCUMENT_CLASSIFICATIONS = new Set<DocumentClassification>([
  DocumentClassification.protected_c,
  DocumentClassification.confidential,
  DocumentClassification.secret,
  DocumentClassification.top_secret,
]);
const MSIP_METADATA_PATTERN =
  /^MSIP_Label_([0-9a-fA-F-]{36})_(Enabled|Name|SetDate|Method|SetMethod|SiteId|ActionId|ContentBits|Tag)$/;
const MSIP_METADATA_SCAN_PATTERN =
  /MSIP_Label_([0-9a-fA-F-]{36})_(Enabled|Name|SetDate|Method|SetMethod|SiteId|ActionId|ContentBits|Tag)(?:\s*[:=]\s*([^\r\n;]+))?/g;

type MSIPGuidPolicy = {
  id: string;
  classification: DocumentClassification;
  chatClassification?: DataClassification;
  name: {
    en: string;
    fr: string;
  };
  access: boolean;
  match?: {
    tagSuffix: MSIPTagSuffix;
    value?: string;
  };
  priority?: number;
};

type MSIPTagSuffix =
  | 'Enabled'
  | 'Name'
  | 'SetDate'
  | 'Method'
  | 'SetMethod'
  | 'SiteId'
  | 'ActionId'
  | 'ContentBits'
  | 'Tag';

const DEFAULT_MSIP_GUID_POLICIES: Record<string, MSIPGuidPolicy> = {
  'abcdef00-0000-4000-8000-000000000005': {
    id: 'unclassified',
    classification: DocumentClassification.unclassified,
    chatClassification: DataClassification.unclassified,
    name: { en: 'UNCLASSIFIED', fr: 'Non classifié' },
    access: true,
  },
  'abcdef00-0000-4000-8000-000000000004': {
    id: 'unclassified_no_marking',
    classification: DocumentClassification.unclassified,
    chatClassification: DataClassification.unclassified,
    name: { en: 'UNCLASSIFIED', fr: 'Non classifié' },
    access: true,
  },
  'abcdef00-0000-4000-8000-000000000011': {
    id: 'protected_a_no_marking',
    classification: DocumentClassification.protected_a,
    chatClassification: DataClassification.protected_b,
    name: { en: 'PROTECTED A', fr: 'Protégé A' },
    access: true,
  },
  'abcdef00-0000-4000-8000-000000000003': {
    id: 'protected_b_no_marking',
    classification: DocumentClassification.protected_b,
    chatClassification: DataClassification.protected_b,
    name: { en: 'PROTECTED B', fr: 'Protégé B' },
    access: true,
  },
  'abcdef00-0000-4000-8000-000000000006': {
    id: 'protected_a',
    classification: DocumentClassification.protected_a,
    chatClassification: DataClassification.protected_b,
    name: { en: 'PROTECTED A', fr: 'Protégé A' },
    access: true,
  },
  'abcdef00-0000-4000-8000-000000000018': {
    id: 'protected_b',
    classification: DocumentClassification.protected_b,
    chatClassification: DataClassification.protected_b,
    name: { en: 'PROTECTED B', fr: 'Protégé B' },
    access: true,
  },
  'abcdef00-0000-4000-8000-000000000019': {
    id: 'secret',
    classification: DocumentClassification.secret,
    name: { en: 'SECRET', fr: 'Secret' },
    access: false,
  },
  'abcdef00-0000-4000-8000-000000000012': {
    id: 'secret_no_marking',
    classification: DocumentClassification.secret,
    name: { en: 'SECRET', fr: 'Secret' },
    access: false,
  },
  'abcdef00-0000-4000-8000-000000000016': {
    id: 'cabinet_confidences',
    classification: DocumentClassification.secret,
    name: { en: 'Cabinet Confidences', fr: 'Documents confidentiels du Cabinet' },
    access: false,
  },
  'abcdef00-0000-4000-8000-000000000013': {
    id: 'litigation_privilege',
    classification: DocumentClassification.secret,
    name: { en: 'Litigation Privilege', fr: 'Privilège relatif au litige' },
    access: false,
  },
  'abcdef00-0000-4000-8000-000000000010': {
    id: 'negotiations_confidence',
    classification: DocumentClassification.secret,
    name: { en: 'Negotiations Confidence', fr: 'Secret des négociations' },
    access: false,
  },
  'abcdef00-0000-4000-8000-000000000008': {
    id: 'solicitor_client_privilege',
    classification: DocumentClassification.secret,
    name: { en: 'Solicitor-Client Privilege', fr: "Secret professionnel de l'avocat" },
    access: false,
  },
};

type ClassificationEntry = {
  key: string;
  value: string;
};

type MSIPLabelEntry = {
  guid: string;
  enabledKey?: string;
  enabledValue?: string;
  nameKey?: string;
  nameValue?: string;
  setDateKey?: string;
  setMethodKey?: string;
  siteIdKey?: string;
  firstKey?: string;
  valuesBySuffix: Partial<Record<MSIPTagSuffix, string>>;
};

type DocumentClassificationOptions = {
  config?: TDocumentClassificationConfig;
};

export const UploadClassificationErrorCode = {
  blocked: 'upload_document_classification_blocked',
  required: 'upload_document_classification_required',
  unresolved: 'upload_document_classification_unresolved',
  protectedBDisabled: 'upload_document_classification_protected_b_disabled',
  contextNotAllowed: 'upload_document_classification_context_not_allowed',
} as const;

export type UploadClassificationErrorCode =
  (typeof UploadClassificationErrorCode)[keyof typeof UploadClassificationErrorCode];

export interface ExtractedDocumentClassification {
  detectedClassification?: DocumentClassification;
  chatClassification?: DataClassification;
  classificationSourceKey?: string;
  classificationRawValue?: string;
  classificationPolicyId?: string;
  classificationAccess?: boolean;
  msipLabelGuid?: string;
  msipLabelName?: string;
  msipLabelEnabled?: boolean;
  unrecognizedLabel?: boolean;
  hasMSIPMetadata?: boolean;
  officeDocument?: boolean;
  extractionError?: string;
}

export interface UploadClassificationErrorPayload extends ExtractedDocumentClassification {
  error: UploadClassificationErrorCode;
  chatClassification?: DataClassification;
  detailMessage?: string;
  status?: number;
}

export class UploadClassificationError extends Error {
  readonly error: UploadClassificationErrorCode;
  readonly status: number;
  readonly detectedClassification?: DocumentClassification;
  readonly classificationPolicyId?: string;
  readonly classificationAccess?: boolean;
  readonly classificationSourceKey?: string;
  readonly classificationRawValue?: string;
  readonly chatClassification?: DataClassification;
  readonly detailMessage?: string;
  readonly msipLabelGuid?: string;
  readonly msipLabelName?: string;
  readonly msipLabelEnabled?: boolean;
  readonly unrecognizedLabel?: boolean;
  readonly officeDocument?: boolean;
  readonly extractionError?: string;

  constructor(payload: UploadClassificationErrorPayload) {
    const messageKeyByCode: Record<UploadClassificationErrorCode, string> = {
      [UploadClassificationErrorCode.blocked]: 'com_error_files_classification_blocked',
      [UploadClassificationErrorCode.required]: 'com_error_files_classification_required',
      [UploadClassificationErrorCode.unresolved]: 'com_error_files_classification_unresolved',
      [UploadClassificationErrorCode.protectedBDisabled]:
        'com_error_files_classification_protected_b_disabled',
      [UploadClassificationErrorCode.contextNotAllowed]:
        'com_error_files_classification_context_not_allowed',
    };
    super(messageKeyByCode[payload.error]);
    this.name = 'UploadClassificationError';
    this.error = payload.error;
    this.status = payload.status ?? 422;
    this.detectedClassification = payload.detectedClassification;
    this.classificationPolicyId = payload.classificationPolicyId;
    this.classificationAccess = payload.classificationAccess;
    this.classificationSourceKey = payload.classificationSourceKey;
    this.classificationRawValue = payload.classificationRawValue;
    this.chatClassification = payload.chatClassification;
    this.detailMessage = payload.detailMessage;
    this.msipLabelGuid = payload.msipLabelGuid;
    this.msipLabelName = payload.msipLabelName;
    this.msipLabelEnabled = payload.msipLabelEnabled;
    this.unrecognizedLabel = payload.unrecognizedLabel;
    this.officeDocument = payload.officeDocument;
    this.extractionError = payload.extractionError;
  }
}

const decodeXmlEntities = (value: string) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

const stripAccents = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

const normalizeClassificationToken = (value: string) =>
  stripAccents(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const normalizeMarkedClassification = (
  rawValue?: string | null,
): DocumentClassification | undefined => {
  if (!rawValue) {
    return undefined;
  }

  const normalizedValue = normalizeClassificationToken(rawValue);
  if (normalizedValue === '') {
    return undefined;
  }

  if (
    normalizedValue.includes('top secret') ||
    normalizedValue.includes('tres secret') ||
    normalizedValue.includes('tressecret')
  ) {
    return DocumentClassification.top_secret;
  }

  if (normalizedValue.includes('protected c') || normalizedValue.includes('protege c')) {
    return DocumentClassification.protected_c;
  }

  if (normalizedValue.includes('protected b') || normalizedValue.includes('protege b')) {
    return DocumentClassification.protected_b;
  }

  if (normalizedValue.includes('protected a') || normalizedValue.includes('protege a')) {
    return DocumentClassification.protected_a;
  }

  if (
    normalizedValue.includes('unclassified') ||
    normalizedValue.includes('non classifie') ||
    normalizedValue.includes('nonclassifie')
  ) {
    return DocumentClassification.unclassified;
  }

  if (normalizedValue.includes('confidential') || normalizedValue.includes('confidentiel')) {
    return DocumentClassification.confidential;
  }

  if (
    normalizedValue.includes('secret') ||
    normalizedValue.includes('secrete') ||
    normalizedValue.includes('secrets')
  ) {
    return DocumentClassification.secret;
  }

  return undefined;
};

const flattenPdfMetadataValue = (
  source: Record<string, unknown>,
  entries: ClassificationEntry[] = [],
): ClassificationEntry[] => {
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') {
      entries.push({ key, value });
      continue;
    }

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenPdfMetadataValue(value as Record<string, unknown>, entries);
    }
  }

  return entries;
};

const parseMSIPEnabledValue = (value?: string) => {
  if (value == null) {
    return undefined;
  }

  return value.trim().toLowerCase() === 'true';
};

const normalizeMSIPGuid = (value: string) => value.trim().toLowerCase();

const getClassificationSensitivity = (classification?: DocumentClassification) => {
  switch (classification) {
    case DocumentClassification.top_secret:
      return 6;
    case DocumentClassification.secret:
      return 5;
    case DocumentClassification.confidential:
      return 4;
    case DocumentClassification.protected_c:
      return 3;
    case DocumentClassification.protected_b:
      return 2;
    case DocumentClassification.protected_a:
      return 1;
    case DocumentClassification.unclassified:
      return 0;
    default:
      return -1;
  }
};

const sortPoliciesByPriority = (first: MSIPGuidPolicy, second: MSIPGuidPolicy) => {
  if (first.priority != null || second.priority != null) {
    return (second.priority ?? 0) - (first.priority ?? 0);
  }

  return (
    getClassificationSensitivity(second.classification) -
    getClassificationSensitivity(first.classification)
  );
};

const getPolicyLabel = (policy: MSIPGuidPolicy) => policy.name.en;

const buildConfiguredPolicyMap = (
  config?: TDocumentClassificationConfig,
): Record<string, MSIPGuidPolicy> => {
  if (config?.enabled === false || !config?.policies?.length) {
    return DEFAULT_MSIP_GUID_POLICIES;
  }

  return config.policies.reduce<Record<string, MSIPGuidPolicy>>(
    (policies, configuredPolicy) => {
      if (configuredPolicy.match.type !== 'msip') {
        return policies;
      }

      const guid = normalizeMSIPGuid(configuredPolicy.match.guid);
      policies[guid] = {
        id: configuredPolicy.id,
        classification: configuredPolicy.classification,
        chatClassification: configuredPolicy.chatClassification,
        name: configuredPolicy.name,
        access: configuredPolicy.access,
        match: {
          tagSuffix: configuredPolicy.match.tagSuffix,
          value: configuredPolicy.match.value,
        },
        priority: configuredPolicy.priority,
      };

      return policies;
    },
    { ...DEFAULT_MSIP_GUID_POLICIES },
  );
};

const getMSIPPolicyValue = (label: MSIPLabelEntry, tagSuffix: MSIPTagSuffix) =>
  label.valuesBySuffix[tagSuffix];

const matchesMSIPPolicy = (label: MSIPLabelEntry, policy: MSIPGuidPolicy) => {
  if (!policy.match) {
    return true;
  }

  const value = getMSIPPolicyValue(label, policy.match.tagSuffix);

  if (policy.match.value == null) {
    return value != null;
  }

  return value?.trim().toLowerCase() === policy.match.value.trim().toLowerCase();
};

const getMSIPLabelSourceKey = (label: MSIPLabelEntry) =>
  label.enabledKey ??
  label.nameKey ??
  label.setDateKey ??
  label.setMethodKey ??
  label.siteIdKey ??
  label.firstKey;

const buildMSIPClassification = (
  label: MSIPLabelEntry,
  policy?: MSIPGuidPolicy,
): ExtractedDocumentClassification => ({
  detectedClassification: policy?.classification,
  chatClassification: policy?.chatClassification,
  classificationSourceKey: getMSIPLabelSourceKey(label),
  classificationRawValue: label.guid,
  classificationPolicyId: policy?.id,
  classificationAccess: policy?.access,
  msipLabelGuid: label.guid,
  msipLabelName: policy ? getPolicyLabel(policy) : label.nameValue,
  msipLabelEnabled: parseMSIPEnabledValue(label.enabledValue),
  unrecognizedLabel: policy == null ? true : undefined,
  hasMSIPMetadata: true,
});

const getMSIPLabelsFromEntries = (entries: ClassificationEntry[]) => {
  const labels = new Map<string, MSIPLabelEntry>();
  let hasMSIPMetadata = false;

  for (const entry of entries) {
    const match = entry.key.match(MSIP_METADATA_PATTERN);
    if (!match) {
      continue;
    }

    hasMSIPMetadata = true;
    const [, rawGuid = '', suffix = ''] = match;
    const guid = normalizeMSIPGuid(rawGuid);
    const tagSuffix = suffix as MSIPTagSuffix;
    const label = labels.get(guid) ?? { guid, valuesBySuffix: {} };
    label.firstKey ??= entry.key;
    label.valuesBySuffix[tagSuffix] = entry.value;

    if (suffix === 'Enabled') {
      label.enabledKey = entry.key;
      label.enabledValue = entry.value;
    } else if (suffix === 'Name') {
      label.nameKey = entry.key;
      label.nameValue = entry.value;
    } else if (suffix === 'SetDate') {
      label.setDateKey = entry.key;
    } else if (suffix === 'SetMethod' || suffix === 'Method') {
      label.setMethodKey = entry.key;
    } else if (suffix === 'SiteId') {
      label.siteIdKey = entry.key;
    }

    labels.set(guid, label);
  }

  return {
    hasMSIPMetadata,
    labels: [...labels.values()],
  };
};

const getMSIPClassification = (
  entries: ClassificationEntry[],
  options: DocumentClassificationOptions = {},
): ExtractedDocumentClassification | null => {
  const { hasMSIPMetadata, labels } = getMSIPLabelsFromEntries(entries);
  const policies = buildConfiguredPolicyMap(options.config);

  if (!hasMSIPMetadata) {
    return null;
  }

  const matchedPolicies = labels
    .map((label) => {
      const policy = policies[label.guid];
      return policy && matchesMSIPPolicy(label, policy) ? { label, policy } : null;
    })
    .filter((entry): entry is { label: MSIPLabelEntry; policy: MSIPGuidPolicy } => entry != null)
    .sort((first, second) => sortPoliciesByPriority(first.policy, second.policy));

  if (matchedPolicies[0]) {
    return buildMSIPClassification(matchedPolicies[0].label, matchedPolicies[0].policy);
  }

  for (const label of labels) {
    if (!(label.guid in policies)) {
      return buildMSIPClassification(label);
    }
  }

  const inactivePolicies = labels
    .map((label) => {
      const policy = policies[label.guid];
      return policy ? { label, policy: { ...policy, access: false } } : null;
    })
    .filter((entry): entry is { label: MSIPLabelEntry; policy: MSIPGuidPolicy } => entry != null)
    .sort((first, second) => sortPoliciesByPriority(first.policy, second.policy));

  return inactivePolicies[0]
    ? buildMSIPClassification(inactivePolicies[0].label, inactivePolicies[0].policy)
    : null;
};

const getExtension = (file: Pick<FileObject, 'originalname'>) =>
  path.extname(file.originalname).toLowerCase();

const hasOfficeExtension = (file: Pick<FileObject, 'originalname'>) => {
  const extension = getExtension(file);
  return OFFICE_EXTENSIONS.has(extension) && !SHARED_OFFICE_EXPORT_EXTENSIONS.has(extension);
};

const hasOOXMLExtension = (file: Pick<FileObject, 'originalname'>) =>
  OOXML_OFFICE_EXTENSIONS.has(getExtension(file));

const isPdfFile = (file: Pick<FileObject, 'mimetype' | 'originalname'>) =>
  file.mimetype === 'application/pdf' || getExtension(file) === '.pdf';

const isZipLikeBuffer = (buffer: Buffer) => buffer[0] === 0x50 && buffer[1] === 0x4b;

const hasOOXMLOfficeParts = async (filePath: string) => {
  const { default: JSZip } = await import('jszip');
  const fileBuffer = await fs.readFile(filePath);
  if (!isZipLikeBuffer(fileBuffer)) {
    return false;
  }

  const zip = await JSZip.loadAsync(fileBuffer);
  return Object.keys(zip.files).some(
    (entry) =>
      entry.startsWith('word/') ||
      entry.startsWith('xl/') ||
      entry.startsWith('ppt/') ||
      entry === 'docProps/custom.xml',
  );
};

const detectOfficeDocument = async (
  file: Pick<FileObject, 'path' | 'mimetype' | 'originalname'>,
) => {
  if (hasOfficeExtension(file)) {
    return {
      officeDocument: true,
      ooxmlDocument: hasOOXMLExtension(file),
    };
  }

  try {
    const contentMatched = await hasOOXMLOfficeParts(file.path);
    return {
      officeDocument: contentMatched,
      ooxmlDocument: contentMatched,
    };
  } catch {
    return {
      officeDocument: false,
      ooxmlDocument: false,
    };
  }
};

const extractPdfClassification = async (
  filePath: string,
  options: DocumentClassificationOptions = {},
): Promise<ExtractedDocumentClassification> => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(await fs.readFile(filePath));
  const loadingTask = getDocument({ data });

  try {
    const pdf = await loadingTask.promise;
    const metadata = await pdf.getMetadata();
    const pdfInfo = (metadata.info ?? {}) as Record<string, unknown> & {
      Custom?: Record<string, unknown>;
    };
    const pdfMetadata = metadata.metadata as { getAll?: () => Record<string, unknown> } | null;
    const entries = flattenPdfMetadataValue({
      ...pdfInfo,
      ...(pdfInfo.Custom ?? {}),
      ...((pdfMetadata?.getAll?.() ?? {}) as Record<string, unknown>),
    });
    return getMSIPClassification(entries, options) ?? { hasMSIPMetadata: false };
  } finally {
    await loadingTask.destroy();
  }
};

const extractOfficeCustomProperties = async (filePath: string): Promise<ClassificationEntry[]> => {
  const { default: JSZip } = await import('jszip');
  const fileBuffer = await fs.readFile(filePath);
  const zip = await JSZip.loadAsync(fileBuffer);
  const customProperties = zip.file('docProps/custom.xml');

  if (!customProperties) {
    return [];
  }

  const xml = await customProperties.async('string');
  const propertyPattern =
    /<property\b[^>]*name="([^"]+)"[^>]*>[\s\S]*?<vt:[^>]+>([\s\S]*?)<\/vt:[^>]+>[\s\S]*?<\/property>/g;
  const entries: ClassificationEntry[] = [];

  for (const match of xml.matchAll(propertyPattern)) {
    const [, key = '', rawValue = ''] = match;
    entries.push({
      key,
      value: decodeXmlEntities(rawValue).trim(),
    });
  }

  return entries;
};

const extractOfficeClassification = async (
  filePath: string,
  options: DocumentClassificationOptions = {},
): Promise<ExtractedDocumentClassification> => {
  const entries = await extractOfficeCustomProperties(filePath);
  return (
    getMSIPClassification(entries, options) ?? {
      hasMSIPMetadata: false,
      officeDocument: true,
    }
  );
};

const extractRawMSIPEntries = async (filePath: string): Promise<ClassificationEntry[]> => {
  const buffer = await fs.readFile(filePath);
  const sources = [buffer.toString('utf8'), buffer.toString('utf16le'), buffer.toString('latin1')];
  const entries: ClassificationEntry[] = [];
  const seen = new Set<string>();

  for (const source of sources) {
    for (const match of source.matchAll(MSIP_METADATA_SCAN_PATTERN)) {
      const [, guid = '', suffix = '', rawValue = ''] = match;
      const value = rawValue.split('\u0000')[0] ?? '';
      const key = `MSIP_Label_${guid}_${suffix}`;
      const entryKey = `${key}:${value}`;
      if (seen.has(entryKey)) {
        continue;
      }

      seen.add(entryKey);
      entries.push({
        key,
        value: value.trim(),
      });
    }
  }

  return entries;
};

const extractRawClassification = async (
  filePath: string,
  options: DocumentClassificationOptions = {},
): Promise<ExtractedDocumentClassification> => {
  const entries = await extractRawMSIPEntries(filePath);
  return getMSIPClassification(entries, options) ?? { hasMSIPMetadata: false };
};

export const extractDocumentClassification = async (
  file: Pick<FileObject, 'path' | 'mimetype' | 'originalname'>,
  options: DocumentClassificationOptions = {},
): Promise<ExtractedDocumentClassification> => {
  const officeDetection = await detectOfficeDocument(file);

  if (officeDetection.officeDocument) {
    try {
      const officeClassification = officeDetection.ooxmlDocument
        ? await extractOfficeClassification(file.path, options)
        : await extractRawClassification(file.path, options);

      return {
        ...officeClassification,
        officeDocument: true,
      };
    } catch (error) {
      return {
        hasMSIPMetadata: false,
        officeDocument: true,
        extractionError:
          error instanceof Error ? error.message : 'office_classification_extract_failed',
      };
    }
  }

  if (isPdfFile(file)) {
    return extractPdfClassification(file.path, options);
  }

  return extractRawClassification(file.path, options);
};

export const requiresDocumentClassificationMetadata = (
  file: Pick<FileObject, 'mimetype' | 'originalname'>,
): boolean => hasOfficeExtension(file);

export const isBlockedDocumentClassification = (
  classification?: DocumentClassification,
): boolean => {
  if (!classification) {
    return false;
  }

  return BLOCKED_DOCUMENT_CLASSIFICATIONS.has(classification);
};

export const isProtectedDocumentClassification = (
  classification?: DocumentClassification,
): boolean =>
  classification === DocumentClassification.protected_a ||
  classification === DocumentClassification.protected_b;

export const getChatClassificationForDocument = (
  classification?: DocumentClassification,
): DataClassification | undefined => {
  if (
    classification === DocumentClassification.protected_a ||
    classification === DocumentClassification.protected_b
  ) {
    return DataClassification.protected_b;
  }

  if (classification === DocumentClassification.unclassified) {
    return DataClassification.unclassified;
  }

  return undefined;
};

export const normalizeDocumentClassification = normalizeMarkedClassification;

export const isUploadClassificationError = (error: unknown): error is UploadClassificationError =>
  error instanceof UploadClassificationError;
