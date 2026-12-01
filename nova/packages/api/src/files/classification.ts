import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import {
  DataClassification,
  DocumentClassification,
  removeNullishValues,
} from 'librechat-data-provider';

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
/**
 * MSIP GUIDs of the Protected B release caveats: Cabinet confidences, solicitor-client
 * privilege, litigation privilege and negotiations confidence. They are identified by GUID,
 * never by configured policy id. Uploads carrying one stay fail-closed unless the Admin Center
 * caveat switch is on, and generated files are never stamped with one.
 */
export const PROTECTED_B_CAVEAT_MSIP_GUIDS: ReadonlySet<string> = new Set([
  'abcdef00-0000-4000-8000-000000000016',
  'abcdef00-0000-4000-8000-000000000008',
  'abcdef00-0000-4000-8000-000000000013',
  'abcdef00-0000-4000-8000-000000000010',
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
  /** Set when any `Enabled` entry for this GUID reads false, whatever order entries arrive in. */
  disabledEntrySeen?: true;
  valuesBySuffix: Partial<Record<MSIPTagSuffix, string>>;
};

type MatchedMSIPPolicy = {
  label: MSIPLabelEntry;
  policy: MSIPGuidPolicy;
  caveatOverride?: true;
};

type DocumentClassificationOptions = {
  config?: TDocumentClassificationConfig;
  /**
   * Admin Center caveat switch (`ProtectedBConfig.cabinetConfidenceCaveatEnabled`), read fresh
   * per upload. Only `true` admits caveat-labelled uploads as Protected B.
   */
  protectedBCaveatsEnabled?: boolean;
  /**
   * Set for PDFs only. A PDF often carries the label of the tenant that published it, whose GUIDs
   * Nova cannot know. When no label on the file is recognised, the file is admitted as unlabelled
   * and the unrecognised label stays in its metadata and audit record. A recognised label on the
   * same file, active or not, still decides the outcome.
   */
  admitUnrecognizedLabels?: boolean;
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
  /** PDFs only: the unrecognised label is recorded but does not reject the upload. */
  unrecognizedLabelAdmitted?: boolean;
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

const isBlockingPolicy = (policy: MSIPGuidPolicy) =>
  policy.access === false || BLOCKED_DOCUMENT_CLASSIFICATIONS.has(policy.classification);

/** Keeps the policy identity; configured classification, access and priority do not apply. */
const toProtectedBCaveatPolicy = ({ id, name, match }: MSIPGuidPolicy): MSIPGuidPolicy => ({
  id,
  name,
  match,
  classification: DocumentClassification.protected_b,
  chatClassification: DataClassification.protected_b,
  access: true,
});

/**
 * With the caveat switch on, a caveat label resolves to Protected B only when it is active
 * (`MSIP_Label_<guid>_Enabled = true`, with no `false` entry for the same GUID) and also matches
 * its policy. A valueless or non-`Enabled` YAML match can never admit a disabled or unmarked
 * label: those keep their configured policy.
 */
const matchMSIPLabel = (
  label: MSIPLabelEntry,
  policy: MSIPGuidPolicy | undefined,
  protectedBCaveatsEnabled: boolean,
): MatchedMSIPPolicy | null => {
  if (!policy) {
    return null;
  }

  if (
    protectedBCaveatsEnabled &&
    PROTECTED_B_CAVEAT_MSIP_GUIDS.has(label.guid) &&
    label.disabledEntrySeen !== true &&
    parseMSIPEnabledValue(label.enabledValue) === true &&
    matchesMSIPPolicy(label, policy)
  ) {
    return { label, policy: toProtectedBCaveatPolicy(policy), caveatOverride: true };
  }

  return matchesMSIPPolicy(label, policy) ? { label, policy } : null;
};

/**
 * A caveat never makes a file more permissive than its other labels: any blocking label wins
 * regardless of priority, and is rejected even when configuration admits it on its own, because
 * caveated content above Protected B has no workflow. Otherwise the caveat is reported so
 * metadata and audit name it.
 */
const selectMatchedPolicy = (
  sortedPolicies: MatchedMSIPPolicy[],
): MatchedMSIPPolicy | undefined => {
  const caveat = sortedPolicies.find((entry) => entry.caveatOverride);
  if (!caveat) {
    return sortedPolicies[0];
  }

  const blocking = sortedPolicies.find(
    (entry) => !entry.caveatOverride && isBlockingPolicy(entry.policy),
  );
  if (!blocking) {
    return caveat;
  }

  return { ...blocking, policy: { ...blocking.policy, access: false } };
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
      if (parseMSIPEnabledValue(entry.value) === false) {
        label.disabledEntrySeen = true;
      }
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

  const protectedBCaveatsEnabled = options.protectedBCaveatsEnabled === true;
  const matchedPolicies = labels
    .map((label) => matchMSIPLabel(label, policies[label.guid], protectedBCaveatsEnabled))
    .filter((entry): entry is MatchedMSIPPolicy => entry != null)
    .sort((first, second) => sortPoliciesByPriority(first.policy, second.policy));
  const selected = selectMatchedPolicy(matchedPolicies);
  const unknownLabel = labels.find((label) => !(label.guid in policies));

  // Fail closed: an admitted caveat never hides an unrecognised label on the same file.
  if (selected?.caveatOverride && unknownLabel) {
    return buildMSIPClassification(unknownLabel);
  }

  if (selected) {
    return buildMSIPClassification(selected.label, selected.policy);
  }

  if (unknownLabel && options.admitUnrecognizedLabels !== true) {
    return buildMSIPClassification(unknownLabel);
  }

  const inactivePolicies = labels
    .map((label) => {
      const policy = policies[label.guid];
      return policy ? { label, policy: { ...policy, access: false } } : null;
    })
    .filter((entry): entry is { label: MSIPLabelEntry; policy: MSIPGuidPolicy } => entry != null)
    .sort((first, second) => sortPoliciesByPriority(first.policy, second.policy));

  if (inactivePolicies[0]) {
    return buildMSIPClassification(inactivePolicies[0].label, inactivePolicies[0].policy);
  }

  return unknownLabel
    ? { ...buildMSIPClassification(unknownLabel), unrecognizedLabelAdmitted: true }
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

  const zip = await JSZip.loadAsync(Uint8Array.from(fileBuffer));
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
  const pdf = await getDocument({ data }).promise;

  try {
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
    return (
      getMSIPClassification(entries, { ...options, admitUnrecognizedLabels: true }) ?? {
        hasMSIPMetadata: false,
      }
    );
  } finally {
    await pdf.destroy();
  }
};

const extractOfficeCustomProperties = async (filePath: string): Promise<ClassificationEntry[]> => {
  const { default: JSZip } = await import('jszip');
  const fileBuffer = await fs.readFile(filePath);
  const zip = await JSZip.loadAsync(Uint8Array.from(fileBuffer));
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

const CUSTOM_PROPS_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.custom-properties+xml';
const CUSTOM_PROPS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties';
const MSIP_SITE_ID = 'abcdef00-0000-4000-8000-000000000009';
const CUSTOM_PROPS_FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';

export type GeneratedFileClassification = ExtractedDocumentClassification & {
  classificationInheritedFrom: 'conversation';
};

export type GeneratedFileClassificationMetadata = {
  detectedClassification?: DocumentClassification;
  classificationSourceKey?: string;
  classificationRawValue?: string;
  classificationPolicyId?: string;
  classificationAccess?: boolean;
  chatClassification?: DataClassification;
  msipLabelGuid?: string;
  msipLabelName?: string;
  msipLabelEnabled?: boolean;
  unrecognizedLabel?: boolean;
  classificationInheritedFrom?: 'conversation';
};

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const normalizeConversationClassification = (value?: string | null): DataClassification => {
  if (value === DataClassification.protected_b || value === DocumentClassification.protected_b) {
    return DataClassification.protected_b;
  }

  if (value === DocumentClassification.protected_a) {
    return DataClassification.protected_b;
  }

  return DataClassification.unclassified;
};

const findStampPolicy = (
  targetClassification: DocumentClassification,
  options: DocumentClassificationOptions = {},
): { guid: string; policy: MSIPGuidPolicy } => {
  const policies = buildConfiguredPolicyMap(options.config);
  // Generated files must never carry a release caveat, whatever the YAML or caveat switch says.
  const matches = Object.entries(policies)
    .filter(
      ([guid, policy]) =>
        !PROTECTED_B_CAVEAT_MSIP_GUIDS.has(guid) &&
        policy.classification === targetClassification &&
        policy.access,
    )
    .sort(([, first], [, second]) => sortPoliciesByPriority(first, second));

  const preferred =
    matches.find(([, policy]) => !policy.id.endsWith('_no_marking')) ?? matches[0] ?? null;

  if (preferred) {
    return { guid: preferred[0], policy: preferred[1] };
  }

  if (targetClassification === DocumentClassification.protected_b) {
    return {
      guid: 'abcdef00-0000-4000-8000-000000000018',
      policy: DEFAULT_MSIP_GUID_POLICIES['abcdef00-0000-4000-8000-000000000018'],
    };
  }

  return {
    guid: 'abcdef00-0000-4000-8000-000000000005',
    policy: DEFAULT_MSIP_GUID_POLICIES['abcdef00-0000-4000-8000-000000000005'],
  };
};

/**
 * Maps a conversation's data classification onto the same MSIP metadata
 * shape used for uploads, so generated artifacts inherit chat policy.
 */
export const resolveGeneratedFileClassification = (
  conversationClassification?: string | null,
  options: DocumentClassificationOptions = {},
): GeneratedFileClassification => {
  const chatClassification = normalizeConversationClassification(conversationClassification);
  const detectedClassification =
    chatClassification === DataClassification.protected_b
      ? DocumentClassification.protected_b
      : DocumentClassification.unclassified;
  const { guid, policy } = findStampPolicy(detectedClassification, options);
  const enabledKey = `MSIP_Label_${guid}_Enabled`;

  return {
    detectedClassification,
    chatClassification: policy.chatClassification ?? chatClassification,
    classificationSourceKey: enabledKey,
    classificationRawValue: guid,
    classificationPolicyId: policy.id,
    classificationAccess: policy.access,
    msipLabelGuid: guid,
    msipLabelName: getPolicyLabel(policy),
    msipLabelEnabled: true,
    hasMSIPMetadata: true,
    officeDocument: true,
    classificationInheritedFrom: 'conversation',
  };
};

export const buildGeneratedFileClassificationMetadata = (
  classification: ExtractedDocumentClassification & {
    classificationInheritedFrom?: 'conversation';
  },
): GeneratedFileClassificationMetadata =>
  removeNullishValues({
    detectedClassification: classification.detectedClassification,
    classificationSourceKey: classification.classificationSourceKey,
    classificationRawValue: classification.classificationRawValue,
    classificationPolicyId: classification.classificationPolicyId,
    classificationAccess: classification.classificationAccess,
    chatClassification: classification.chatClassification,
    msipLabelGuid: classification.msipLabelGuid,
    msipLabelName: classification.msipLabelName,
    msipLabelEnabled: classification.msipLabelEnabled,
    unrecognizedLabel: classification.unrecognizedLabel,
    classificationInheritedFrom: classification.classificationInheritedFrom,
  });

export const isStampableOOXMLFilename = (filename: string): boolean =>
  OOXML_OFFICE_EXTENSIONS.has(path.extname(filename).toLowerCase());

const buildMSIPStampProperties = (classification: ExtractedDocumentClassification) => {
  const guid = classification.msipLabelGuid;
  if (!guid) {
    return {} as Record<string, string>;
  }

  const prefix = `MSIP_Label_${guid}`;
  return {
    [`${prefix}_Enabled`]: 'true',
    [`${prefix}_SetDate`]: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    [`${prefix}_Method`]: 'Privileged',
    [`${prefix}_Name`]: classification.msipLabelName ?? guid,
    [`${prefix}_SiteId`]: MSIP_SITE_ID,
    [`${prefix}_ActionId`]: randomUUID(),
    [`${prefix}_ContentBits`]: '0',
  };
};

const parseExistingCustomProperties = (xml: string): ClassificationEntry[] => {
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

const buildCustomPropertiesXml = (properties: Record<string, string>) => {
  const propertyXml = Object.entries(properties)
    .map(
      ([key, value], index) =>
        `<property fmtid="${CUSTOM_PROPS_FMTID}" pid="${
          index + 2
        }" name="${escapeXml(key)}"><vt:lpwstr>${escapeXml(value)}</vt:lpwstr></property>`,
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${propertyXml}</Properties>`;
};

const ensureCustomPropertiesContentType = (contentTypesXml: string) => {
  if (contentTypesXml.includes('PartName="/docProps/custom.xml"')) {
    return contentTypesXml;
  }

  const override = `<Override PartName="/docProps/custom.xml" ContentType="${CUSTOM_PROPS_CONTENT_TYPE}"/>`;
  if (contentTypesXml.includes('</Types>')) {
    return contentTypesXml.replace('</Types>', `${override}</Types>`);
  }

  return contentTypesXml;
};

const hasCustomPropertiesRelationship = (relationshipsXml: string) => {
  const relationshipTypePattern = /<Relationship\b[^>]*\bType=(["'])(.*?)\1[^>]*\/?>/g;

  for (const match of relationshipsXml.matchAll(relationshipTypePattern)) {
    if (match[2] === CUSTOM_PROPS_REL_TYPE) {
      return true;
    }
  }

  return false;
};

const ensureCustomPropertiesRelationship = (relationshipsXml: string) => {
  if (hasCustomPropertiesRelationship(relationshipsXml)) {
    return relationshipsXml;
  }

  const usedIds = [...relationshipsXml.matchAll(/\bId="(rId\d+)"/g)].map((match) => match[1]);
  let nextId = 1;
  while (usedIds.includes(`rId${nextId}`)) {
    nextId += 1;
  }

  const relationship = `<Relationship Id="rId${nextId}" Type="${CUSTOM_PROPS_REL_TYPE}" Target="docProps/custom.xml"/>`;
  if (relationshipsXml.includes('</Relationships>')) {
    return relationshipsXml.replace('</Relationships>', `${relationship}</Relationships>`);
  }

  return relationshipsXml;
};

/**
 * Embeds MSIP custom properties into an OOXML (docx/pptx/xlsx) buffer so
 * generated Office files pass the same upload classification extraction
 * path as user-uploaded documents.
 */
export const stampOOXMLDocumentClassification = async (
  buffer: Buffer,
  classification: ExtractedDocumentClassification,
): Promise<Buffer> => {
  if (!classification.msipLabelGuid || !isZipLikeBuffer(buffer)) {
    return buffer;
  }

  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(Uint8Array.from(buffer));
  const stampProperties = buildMSIPStampProperties(classification);
  const existingCustom = zip.file('docProps/custom.xml');
  const existingEntries = existingCustom
    ? parseExistingCustomProperties(await existingCustom.async('string'))
    : [];

  const mergedProperties = Object.fromEntries([
    ...existingEntries
      .filter((entry) => !entry.key.startsWith('MSIP_Label_'))
      .map((entry) => [entry.key, entry.value] as const),
    ...Object.entries(stampProperties),
  ]);

  zip.file('docProps/custom.xml', buildCustomPropertiesXml(mergedProperties));

  const contentTypesFile = zip.file('[Content_Types].xml');
  if (contentTypesFile) {
    const contentTypesXml = await contentTypesFile.async('string');
    zip.file('[Content_Types].xml', ensureCustomPropertiesContentType(contentTypesXml));
  }

  const relationshipsFile = zip.file('_rels/.rels');
  if (relationshipsFile) {
    const relationshipsXml = await relationshipsFile.async('string');
    zip.file('_rels/.rels', ensureCustomPropertiesRelationship(relationshipsXml));
  }

  const stamped = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  return Buffer.from(stamped);
};
