import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import JSZip from 'jszip';

import type { Logger } from 'pino';

/**
 * Post-execution checks for generated Office files.
 *
 * These files are valid ZIP packages with well-formed XML, so `openpyxl`,
 * `python-pptx` and LibreOffice all load them happily. Word/Excel/PowerPoint
 * still refuse them and offer to "repair", because the defects are semantic
 * conflicts across parts rather than structural damage. Only rule-based checks
 * catch them, so every rule here corresponds to a defect observed in the wild.
 *
 * Findings are advisory: they are appended to stdout so the model can correct
 * the file on its next step. A separate, narrowly-scoped repair handles known
 * PptxGenJS speaker-notes defects before validation and upload.
 */

export interface OfficeValidationIssue {
  /** Groups findings so shared guidance is printed once per file. */
  rule: string;
  part: string;
  detail: string;
  guidance: string;
}

export interface OfficeValidationResult {
  name: string;
  issues: OfficeValidationIssue[];
}

export interface OfficeRepairResult {
  name: string;
  repairs: string[];
  failed?: true;
}

/** Skip anything large enough that scanning would meaningfully delay a run. */
const MAX_VALIDATION_BYTES = 25 * 1024 * 1024;
/** Keeps the stdout report bounded when a defect repeats across many parts. */
const MAX_PARTS_REPORTED = 4;
const MAX_LOCATIONS_REPORTED = 3;

const SPREADSHEET_EXTENSIONS = new Set(['.xlsx', '.xlsm', '.xltx', '.xltm']);
const PRESENTATION_EXTENSIONS = new Set(['.pptx', '.pptm', '.potx', '.potm']);

const SHEET_RELS_PATTERN = /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/;
const WORKSHEET_PATTERN = /^xl\/worksheets\/sheet\d+\.xml$/;
const TABLE_PATTERN = /^xl\/tables\/table\d+\.xml$/;
const SLIDE_PART_PATTERN = /^ppt\/slides\/slide\d+\.xml$/;
const PRESENTATION_FIELD_PART_PATTERN =
  /^ppt\/(?:slides\/slide|slideLayouts\/slideLayout|slideMasters\/slideMaster|notesSlides\/notesSlide|notesMasters\/notesMaster)\d+\.xml$/;
const NOTES_PART_PATTERN = /^ppt\/notes(?:Slides\/notesSlide|Masters\/notesMaster)\d+\.xml$/;
const NOTES_MASTER_RELS_PATTERN = /^ppt\/notesMasters\/_rels\/notesMaster\d+\.xml\.rels$/;
const SLIDE_MASTER_RELS_PATTERN = /^ppt\/slideMasters\/_rels\/slideMaster\d+\.xml\.rels$/;
const THEME_PART_PATTERN = /^ppt\/theme\/theme(\d+)\.xml$/;
const PRESENTATION_PART = 'ppt/presentation.xml';
const CONTENT_TYPES_PART = '[Content_Types].xml';

const RELATIONSHIP_PATTERN = /<Relationship\b[^>]*\/>/g;
const HYPERLINK_REL_TYPE = '/relationships/hyperlink';
const THEME_REL_TYPE = '/relationships/theme';
const TARGET_PATTERN = /\bTarget="([^"]*)"/;
const TARGET_MODE_PATTERN = /\bTargetMode="([^"]*)"/;
const TYPE_PATTERN = /\bType="([^"]*)"/;
const ID_PATTERN = /\bId="([^"]*)"/;

const TABLE_DISPLAY_NAME_PATTERN = /<table\b[^>]*\bdisplayName="([^"]+)"/;
const TABLE_REF_PATTERN = /<table\b[^>]*\bref="([^"]+)"/;
const WORKSHEET_AUTOFILTER_PATTERN =
  /<autoFilter\b[^>]*\bref="([^"]+)"[^>]*(?:\/>|><\/autoFilter>)/g;
const HYPERLINK_REF_PATTERN = /<hyperlink\b[^>]*\bref="([^"]+)"[^>]*?\b[\w.-]+:id="([^"]+)"/g;

const CNVPR_PATTERN = /<p:cNvPr\b[^>]*\bid="(\d+)"[^>]*\bname="([^"]*)"/g;
const EXTENT_PATTERN = /<a:ext\b[^>]*\b(cx|cy)="(-\d+)"/g;
const NOTES_MASTER_ID_LIST_PATTERN = /<(?:[A-Za-z_][\w.-]*:)?notesMasterIdLst\b/;
const SLIDE_ID_LIST_PATTERN = /<(?:[A-Za-z_][\w.-]*:)?sldIdLst\b/;
const TEXT_FIELD_ID_PATTERN = /<(?:[A-Za-z_][\w.-]*:)?fld\b[^>]*\bid="([^"]+)"/g;
const CREATION_ID_PATTERN = /<(?:[A-Za-z_][\w.-]*:)?creationId\b[^>]*\bval="(\d+)"/g;

const GUIDANCE = {
  internalHyperlink:
    'Excel treats a "#..." target as an invalid URI and repairs the workbook. Write in-sheet ' +
    'links as a location rather than a relationship, e.g. ' +
    'cell.hyperlink = Hyperlink(ref=cell.coordinate, location="\'Sheet\'!A1").',
  duplicateTableName:
    'A table displayName must be unique across the workbook. Give each table its own name.',
  autoFilterOverlap:
    'Excel repairs a workbook when the same range has both a worksheet AutoFilter and a table. ' +
    'Do not call worksheet.auto_filter.ref on a range that is already a Table; the table owns ' +
    'its own filter (table.autoFilter is on by default in openpyxl).',
  duplicateShapeId:
    'Every <p:cNvPr> on a slide needs a unique id. Let python-pptx assign ids rather than ' +
    'hardcoding them, and do not copy a shape\'s XML onto a slide that already uses that id.',
  negativeExtent:
    'Shape width and height must be >= 0. Negative values usually come from computing ' +
    'end-minus-start for a line drawn right-to-left or bottom-to-top; use the smaller ' +
    'coordinate as the origin with a positive size, and set flipH/flipV for direction.',
  presentationElementOrder:
    'In ppt/presentation.xml, <p:notesMasterIdLst> must come before <p:sldIdLst>. Insert the ' +
    'notes-master relationship before the slide ID list instead of appending it after slides ' +
    'are created.',
  duplicateTextFieldId:
    'Every <a:fld id> GUID must be unique across the presentation. PptxGenJS 4.0.1 reuses ' +
    'its slide-number GUID in speaker notes; assign a new GUID to every text field before ' +
    'saving the package.',
  sharedNotesTheme:
    'A notes master needs its own theme part. Copy the slide-master theme to a dedicated ' +
    'ppt/theme/themeN.xml, retarget the notes-master relationship, and add its content type.',
  validationFailure:
    'The validator could not inspect this Office package. Rewrite the file and run validation again.',
} as const;

const readEntry = async (zip: JSZip, part: string): Promise<string | null> => {
  const file = zip.file(part);
  return file ? file.async('string') : null;
};

const relationshipOwnerPart = (relationshipPart: string): string =>
  relationshipPart.replace('/_rels/', '/').replace(/\.rels$/, '');

const resolveRelationshipTarget = (relationshipPart: string, target: string): string => {
  if (target.startsWith('/')) {
    return path.posix.normalize(target.slice(1));
  }
  return path.posix.normalize(
    path.posix.join(path.posix.dirname(relationshipOwnerPart(relationshipPart)), target),
  );
};

interface ThemeRelationship {
  element: string;
  target: string;
  themePart: string;
}

const findThemeRelationship = (relationshipPart: string, xml: string): ThemeRelationship | null => {
  const element = (xml.match(RELATIONSHIP_PATTERN) ?? []).find((relationship) =>
    (relationship.match(TYPE_PATTERN)?.[1] ?? '').endsWith(THEME_REL_TYPE),
  );
  const target = element?.match(TARGET_PATTERN)?.[1];
  if (!element || !target) {
    return null;
  }
  return {
    element,
    target,
    themePart: resolveRelationshipTarget(relationshipPart, target),
  };
};

const slideMasterThemeParts = async (zip: JSZip): Promise<Set<string>> => {
  const themes = new Set<string>();
  for (const part of Object.keys(zip.files)) {
    if (!SLIDE_MASTER_RELS_PATTERN.test(part)) {
      continue;
    }
    const xml = await readEntry(zip, part);
    const relationship = xml ? findThemeRelationship(part, xml) : null;
    if (relationship) {
      themes.add(relationship.themePart);
    }
  }
  return themes;
};

const duplicatesOf = (values: string[]): string[] => {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
      continue;
    }
    seen.add(value);
  }
  return [...duplicates];
};

const summarize = (values: string[], limit: number): string => {
  const shown = values.slice(0, limit).join(', ');
  const hidden = values.length - limit;
  return hidden > 0 ? `${shown} (+${hidden} more)` : shown;
};

/**
 * `cell.hyperlink = "#'Sheet'!A1"` writes an External relationship whose target
 * is not a valid URI. Excel rejects the relationship and repairs the workbook.
 */
const checkInternalHyperlinks = async (zip: JSZip): Promise<OfficeValidationIssue[]> => {
  const issues: OfficeValidationIssue[] = [];

  for (const part of Object.keys(zip.files)) {
    if (!SHEET_RELS_PATTERN.test(part)) {
      continue;
    }

    const xml = await readEntry(zip, part);
    if (!xml) {
      continue;
    }

    const offenders = new Map<string, string>();
    for (const relationship of xml.match(RELATIONSHIP_PATTERN) ?? []) {
      const type = relationship.match(TYPE_PATTERN)?.[1] ?? '';
      const target = relationship.match(TARGET_PATTERN)?.[1] ?? '';
      const mode = relationship.match(TARGET_MODE_PATTERN)?.[1] ?? '';
      const id = relationship.match(ID_PATTERN)?.[1] ?? '';
      if (type.endsWith(HYPERLINK_REL_TYPE) && mode === 'External' && target.startsWith('#')) {
        offenders.set(id, target);
      }
    }

    if (offenders.size === 0) {
      continue;
    }

    const sheetPart = part.replace('/_rels/', '/').replace(/\.rels$/, '');
    const sheetXml = (await readEntry(zip, sheetPart)) ?? '';
    const cells: string[] = [];
    for (const match of sheetXml.matchAll(HYPERLINK_REF_PATTERN)) {
      const [, ref = '', relationshipId = ''] = match;
      if (offenders.has(relationshipId)) {
        cells.push(ref);
      }
    }

    const where = cells.length > 0 ? ` at ${summarize(cells, MAX_LOCATIONS_REPORTED)}` : '';
    issues.push({
      rule: 'internal hyperlinks written as External relationships',
      part: sheetPart,
      detail: `${offenders.size}${where}, e.g. Target="${[...offenders.values()][0]}"`,
      guidance: GUIDANCE.internalHyperlink,
    });
  }

  return issues;
};

const checkDuplicateTableNames = async (zip: JSZip): Promise<OfficeValidationIssue[]> => {
  const names: string[] = [];

  for (const part of Object.keys(zip.files)) {
    if (!TABLE_PATTERN.test(part)) {
      continue;
    }
    const displayName = (await readEntry(zip, part))?.match(TABLE_DISPLAY_NAME_PATTERN)?.[1];
    if (displayName) {
      names.push(displayName);
    }
  }

  const duplicates = duplicatesOf(names);
  if (duplicates.length === 0) {
    return [];
  }

  return [
    {
      rule: 'duplicate table names',
      part: 'xl/tables',
      detail: duplicates.join(', '),
      guidance: GUIDANCE.duplicateTableName,
    },
  ];
};

/**
 * Excel repairs a workbook when a range is filtered by both a worksheet-level
 * AutoFilter and a table. The table already owns its own filter.
 */
const checkConflictingAutoFilters = async (zip: JSZip): Promise<OfficeValidationIssue[]> => {
  const tableRanges = new Set<string>();

  for (const part of Object.keys(zip.files)) {
    if (!TABLE_PATTERN.test(part)) {
      continue;
    }
    const ref = (await readEntry(zip, part))?.match(TABLE_REF_PATTERN)?.[1];
    if (ref) {
      tableRanges.add(ref);
    }
  }

  if (tableRanges.size === 0) {
    return [];
  }

  const issues: OfficeValidationIssue[] = [];

  for (const part of Object.keys(zip.files)) {
    if (!WORKSHEET_PATTERN.test(part)) {
      continue;
    }

    const xml = await readEntry(zip, part);
    if (!xml) {
      continue;
    }

    const overlaps: string[] = [];
    for (const match of xml.matchAll(WORKSHEET_AUTOFILTER_PATTERN)) {
      const ref = match[1] ?? '';
      if (tableRanges.has(ref)) {
        overlaps.push(ref);
      }
    }

    if (overlaps.length === 0) {
      continue;
    }

    issues.push({
      rule: 'worksheet AutoFilter overlapping a table',
      part,
      detail: overlaps.join(', '),
      guidance: GUIDANCE.autoFilterOverlap,
    });
  }

  return issues;
};

/** Shape ids must be unique within a slide; PowerPoint repairs on collision. */
const checkDuplicateShapeIds = async (
  zip: JSZip,
  part: string,
): Promise<OfficeValidationIssue[]> => {
  const xml = await readEntry(zip, part);
  if (!xml) {
    return [];
  }

  const ids: string[] = [];
  const namesById = new Map<string, string[]>();
  for (const match of xml.matchAll(CNVPR_PATTERN)) {
    const [, id = '', name = ''] = match;
    ids.push(id);
    namesById.set(id, [...(namesById.get(id) ?? []), name]);
  }

  const duplicates = duplicatesOf(ids);
  if (duplicates.length === 0) {
    return [];
  }

  return [
    {
      rule: 'duplicate shape ids',
      part,
      detail: duplicates
        .map((id) => `id=${id} (${(namesById.get(id) ?? []).join(' / ')})`)
        .join('; '),
      guidance: GUIDANCE.duplicateShapeId,
    },
  ];
};

/** `a:ext` is ST_PositiveCoordinate; python-pptx's own setters reject negatives. */
const checkNegativeExtents = async (
  zip: JSZip,
  part: string,
): Promise<OfficeValidationIssue[]> => {
  const xml = await readEntry(zip, part);
  if (!xml) {
    return [];
  }

  const offenders = [...xml.matchAll(EXTENT_PATTERN)].map(
    ([, axis = '', value = '']) => `${axis}="${value}"`,
  );
  if (offenders.length === 0) {
    return [];
  }

  return [
    {
      rule: 'negative shape extents',
      part,
      detail: summarize(offenders, MAX_LOCATIONS_REPORTED),
      guidance: GUIDANCE.negativeExtent,
    },
  ];
};

const checkPresentationElementOrder = async (zip: JSZip): Promise<OfficeValidationIssue[]> => {
  const xml = await readEntry(zip, PRESENTATION_PART);
  if (!xml) {
    return [];
  }

  const notesMasterIndex = xml.search(NOTES_MASTER_ID_LIST_PATTERN);
  const slideListIndex = xml.search(SLIDE_ID_LIST_PATTERN);
  if (notesMasterIndex < 0 || slideListIndex < 0 || notesMasterIndex < slideListIndex) {
    return [];
  }

  return [
    {
      rule: 'notes master list after slide list',
      part: PRESENTATION_PART,
      detail: '<p:notesMasterIdLst> follows <p:sldIdLst>',
      guidance: GUIDANCE.presentationElementOrder,
    },
  ];
};

/** DrawingML text-field ids are document-wide GUIDs, not per-slide ids. */
const checkDuplicateTextFieldIds = async (zip: JSZip): Promise<OfficeValidationIssue[]> => {
  const firstLocationById = new Map<string, string>();
  const issues: OfficeValidationIssue[] = [];

  for (const part of Object.keys(zip.files).sort()) {
    if (!PRESENTATION_FIELD_PART_PATTERN.test(part)) {
      continue;
    }

    const xml = await readEntry(zip, part);
    if (!xml) {
      continue;
    }

    for (const match of xml.matchAll(TEXT_FIELD_ID_PATTERN)) {
      const id = match[1] ?? '';
      const normalizedId = id.toUpperCase();
      const firstLocation = firstLocationById.get(normalizedId);
      if (!firstLocation) {
        firstLocationById.set(normalizedId, part);
        continue;
      }

      issues.push({
        rule: 'duplicate text-field GUIDs',
        part,
        detail: `id=${id} also appears in ${firstLocation}`,
        guidance: GUIDANCE.duplicateTextFieldId,
      });
    }
  }

  return issues;
};

/** Desktop PowerPoint repairs a notes master that reuses a slide master's theme part. */
const checkNotesMasterHasDedicatedTheme = async (
  zip: JSZip,
): Promise<OfficeValidationIssue[]> => {
  const sharedThemes = await slideMasterThemeParts(zip);
  if (sharedThemes.size === 0) {
    return [];
  }

  const issues: OfficeValidationIssue[] = [];
  for (const part of Object.keys(zip.files).sort()) {
    if (!NOTES_MASTER_RELS_PATTERN.test(part)) {
      continue;
    }
    const xml = await readEntry(zip, part);
    const relationship = xml ? findThemeRelationship(part, xml) : null;
    if (!relationship || !sharedThemes.has(relationship.themePart)) {
      continue;
    }
    issues.push({
      rule: 'notes master shares a slide-master theme',
      part,
      detail: `Target="${relationship.target}" resolves to ${relationship.themePart}`,
      guidance: GUIDANCE.sharedNotesTheme,
    });
  }
  return issues;
};

const nextTextFieldId = (seen: Set<string>): string => {
  let id: string;
  do {
    id = `{${randomUUID().toUpperCase()}}`;
  } while (seen.has(id));
  seen.add(id);
  return id;
};

const nextCreationId = (seen: Set<string>): string => {
  let id: string;
  do {
    id = randomBytes(4).readUInt32BE(0).toString();
  } while (seen.has(id));
  seen.add(id);
  return id;
};

/**
 * PptxGenJS 4.0.1 emits the same field GUID and p14:creationId in every notes
 * part. PowerPoint treats the cross-part collisions as corrupt metadata.
 */
const repairDuplicateNotesIdentifiers = async (zip: JSZip): Promise<number> => {
  const seenFieldIds = new Set<string>();
  const seenCreationIds = new Set<string>();
  let repairedParts = 0;

  for (const part of Object.keys(zip.files).sort()) {
    if (!NOTES_PART_PATTERN.test(part)) {
      continue;
    }

    const xml = await readEntry(zip, part);
    if (!xml) {
      continue;
    }

    let changed = false;
    let repairedXml = xml.replace(TEXT_FIELD_ID_PATTERN, (element, id: string) => {
      const normalizedId = id.toUpperCase();
      if (!seenFieldIds.has(normalizedId)) {
        seenFieldIds.add(normalizedId);
        return element;
      }
      changed = true;
      return element.replace(`id="${id}"`, `id="${nextTextFieldId(seenFieldIds)}"`);
    });

    repairedXml = repairedXml.replace(CREATION_ID_PATTERN, (element, id: string) => {
      if (!seenCreationIds.has(id)) {
        seenCreationIds.add(id);
        return element;
      }
      changed = true;
      return element.replace(`val="${id}"`, `val="${nextCreationId(seenCreationIds)}"`);
    });

    if (changed) {
      zip.file(part, repairedXml);
      repairedParts += 1;
    }
  }

  return repairedParts;
};

const nextThemePart = (zip: JSZip): string => {
  const used = new Set<number>();
  for (const part of Object.keys(zip.files)) {
    const number = part.match(THEME_PART_PATTERN)?.[1];
    if (number) {
      used.add(Number(number));
    }
  }

  let candidate = 2;
  while (used.has(candidate)) {
    candidate += 1;
  }
  return `ppt/theme/theme${candidate}.xml`;
};

const addThemeContentType = (contentTypes: string, themePart: string): string | null => {
  const partName = `/${themePart}`;
  if (contentTypes.includes(`PartName="${partName}"`)) {
    return contentTypes;
  }
  if (!contentTypes.includes('</Types>')) {
    return null;
  }

  const override =
    `<Override PartName="${partName}" ` +
    'ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>';
  return contentTypes.replace('</Types>', `${override}</Types>`);
};

/**
 * PptxGenJS 4.0.1 points notesMaster1 at the presentation's theme1. Desktop
 * PowerPoint repairs that relationship; a notes master needs its own theme
 * part even when the theme XML is identical.
 */
const repairNotesMasterThemeRelationships = async (zip: JSZip): Promise<number> => {
  const contentTypes = await readEntry(zip, CONTENT_TYPES_PART);
  if (!contentTypes) {
    return 0;
  }

  const sharedThemes = await slideMasterThemeParts(zip);
  if (sharedThemes.size === 0) {
    return 0;
  }

  let currentContentTypes = contentTypes;
  let repairedRelationships = 0;

  for (const part of Object.keys(zip.files).sort()) {
    if (!NOTES_MASTER_RELS_PATTERN.test(part)) {
      continue;
    }

    const xml = await readEntry(zip, part);
    if (!xml) {
      continue;
    }

    const sharedThemeRelationship = findThemeRelationship(part, xml);
    if (!sharedThemeRelationship || !sharedThemes.has(sharedThemeRelationship.themePart)) {
      continue;
    }
    const sourceTheme = zip.file(sharedThemeRelationship.themePart);
    if (!sourceTheme) {
      continue;
    }

    const themePart = nextThemePart(zip);
    const updatedContentTypes = addThemeContentType(currentContentTypes, themePart);
    if (!updatedContentTypes) {
      continue;
    }

    const themeTarget = `../theme/${path.posix.basename(themePart)}`;
    const repairedRelationship = sharedThemeRelationship.element.replace(
      TARGET_PATTERN,
      `Target="${themeTarget}"`,
    );
    zip.file(part, xml.replace(sharedThemeRelationship.element, repairedRelationship));
    zip.file(themePart, await sourceTheme.async('nodebuffer'));
    currentContentTypes = updatedContentTypes;
    repairedRelationships += 1;
  }

  if (repairedRelationships > 0) {
    zip.file(CONTENT_TYPES_PART, currentContentTypes);
  }
  return repairedRelationships;
};

const repairPresentation = async (zip: JSZip): Promise<string[]> => {
  const repairs: string[] = [];
  const repairedThemeRelationships = await repairNotesMasterThemeRelationships(zip);
  if (repairedThemeRelationships > 0) {
    repairs.push(`gave ${repairedThemeRelationships} notes master(s) a dedicated theme`);
  }

  const repairedIdentifierParts = await repairDuplicateNotesIdentifiers(zip);
  if (repairedIdentifierParts > 0) {
    repairs.push(`regenerated duplicate notes identifiers in ${repairedIdentifierParts} part(s)`);
  }
  return repairs;
};

const validateWorkbook = async (zip: JSZip): Promise<OfficeValidationIssue[]> => [
  ...(await checkInternalHyperlinks(zip)),
  ...(await checkDuplicateTableNames(zip)),
  ...(await checkConflictingAutoFilters(zip)),
];

const validatePresentation = async (zip: JSZip): Promise<OfficeValidationIssue[]> => {
  const issues = [
    ...(await checkPresentationElementOrder(zip)),
    ...(await checkDuplicateTextFieldIds(zip)),
    ...(await checkNotesMasterHasDedicatedTheme(zip)),
  ];

  for (const part of Object.keys(zip.files)) {
    if (!SLIDE_PART_PATTERN.test(part)) {
      continue;
    }
    issues.push(...(await checkDuplicateShapeIds(zip, part)));
    issues.push(...(await checkNegativeExtents(zip, part)));
  }

  return issues;
};

/**
 * Repairs the known PptxGenJS 4.0.1 speaker-notes package defects. Other
 * Office formats and presentations without the exact defect signature are
 * left byte-for-byte unchanged. Errors never affect the result of a run.
 */
export async function repairGeneratedPowerPointFiles(
  files: Array<{ name: string; path: string }>,
  log: Logger,
): Promise<OfficeRepairResult[]> {
  const results: OfficeRepairResult[] = [];

  for (const file of files) {
    if (path.extname(file.name).toLowerCase() !== '.pptx') {
      continue;
    }

    let temporaryPath: string | null = null;
    try {
      const stats = await fs.lstat(file.path);
      if (!stats.isFile() || stats.size > MAX_VALIDATION_BYTES) {
        continue;
      }

      const zip = await JSZip.loadAsync(await fs.readFile(file.path));
      const repairs = await repairPresentation(zip);
      if (repairs.length === 0) {
        continue;
      }

      const repaired = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
      });
      temporaryPath = `${file.path}.office-repair-${randomUUID()}`;
      await fs.writeFile(temporaryPath, repaired, {
        flag: 'wx',
        mode: stats.mode & 0o777,
      });
      await fs.rename(temporaryPath, file.path);
      temporaryPath = null;
      results.push({ name: file.name, repairs });
    } catch (error) {
      log.warn({ err: error, file: file.name }, 'PowerPoint notes repair failed');
      results.push({ name: file.name, repairs: [], failed: true });
    } finally {
      if (temporaryPath) {
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
      }
    }
  }

  return results;
}

const validateOfficeFile = async (
  filePath: string,
  name: string,
): Promise<OfficeValidationIssue[]> => {
  const extension = path.extname(name).toLowerCase();
  const isSpreadsheet = SPREADSHEET_EXTENSIONS.has(extension);
  const isPresentation = PRESENTATION_EXTENSIONS.has(extension);

  if (!isSpreadsheet && !isPresentation) {
    return [];
  }

  const stats = await fs.stat(filePath);
  if (stats.size > MAX_VALIDATION_BYTES) {
    return [];
  }

  const zip = await JSZip.loadAsync(await fs.readFile(filePath));
  return isSpreadsheet ? validateWorkbook(zip) : validatePresentation(zip);
};

/**
 * Validates every generated Office file. Inspection errors become retryable
 * findings: they never fail the run or prevent the candidate file being returned.
 */
export async function validateGeneratedOfficeFiles(
  files: Array<{ name: string; path: string }>,
  log: Logger,
): Promise<OfficeValidationResult[]> {
  const results: OfficeValidationResult[] = [];

  for (const file of files) {
    try {
      const issues = await validateOfficeFile(file.path, file.name);
      if (issues.length > 0) {
        results.push({ name: file.name, issues });
      }
    } catch (error) {
      log.warn({ err: error, file: file.name }, 'Office validation failed');
      const extension = path.extname(file.name).toLowerCase();
      if (SPREADSHEET_EXTENSIONS.has(extension) || PRESENTATION_EXTENSIONS.has(extension)) {
        results.push({
          name: file.name,
          issues: [
            {
              rule: 'Office package could not be validated',
              part: file.name,
              detail: 'the validator could not inspect the generated package',
              guidance: GUIDANCE.validationFailure,
            },
          ],
        });
      }
    }
  }

  return results;
}

const groupByRule = (issues: OfficeValidationIssue[]): Map<string, OfficeValidationIssue[]> => {
  const grouped = new Map<string, OfficeValidationIssue[]>();
  for (const issue of issues) {
    grouped.set(issue.rule, [...(grouped.get(issue.rule) ?? []), issue]);
  }
  return grouped;
};

/**
 * Renders findings for stdout, collapsing a repeated defect into one entry so a
 * workbook with the same problem on twelve sheets does not print twelve times.
 * Phrased so the model treats it as actionable rather than as program output.
 */
export function formatOfficeValidationReport(
  results: OfficeValidationResult[],
  repairs: OfficeRepairResult[] = [],
): string {
  const failedRepairs = repairs.filter((repair) => repair.failed);
  if (results.length === 0 && failedRepairs.length === 0) {
    return '';
  }

  const retryFiles = new Map<string, Set<string>>();
  for (const result of results) {
    retryFiles.set(result.name, new Set(result.issues.map((issue) => issue.rule)));
  }
  for (const repair of failedRepairs) {
    const reasons = retryFiles.get(repair.name) ?? new Set<string>();
    reasons.add('automatic PowerPoint repair failed');
    retryFiles.set(repair.name, reasons);
  }

  const retrySignal = {
    version: 1,
    files: [...retryFiles].map(([name, reasons]) => ({
      name,
      format: path.extname(name).slice(1).toLowerCase(),
      reasons: [...reasons],
    })),
  };

  const lines = [
    '',
    `[NOVA_ARTIFACT_RETRY] ${JSON.stringify(retrySignal)}`,
    '[office-validation] The file(s) below were saved, but Office will prompt to repair them.',
    '[office-validation] Please fix the code and write them again.',
  ];

  for (const result of results) {
    lines.push(`[office-validation] ${result.name}`);

    for (const [rule, issues] of groupByRule(result.issues)) {
      const locations = issues.map((issue) => `${issue.part}: ${issue.detail}`);
      lines.push(`[office-validation]   ${rule} - ${issues.length} part(s)`);
      for (const location of locations.slice(0, MAX_PARTS_REPORTED)) {
        lines.push(`[office-validation]     ${location}`);
      }
      if (locations.length > MAX_PARTS_REPORTED) {
        lines.push(
          `[office-validation]     ... and ${locations.length - MAX_PARTS_REPORTED} more part(s)`,
        );
      }
      lines.push(`[office-validation]     -> ${issues[0].guidance}`);
    }
  }

  for (const repair of failedRepairs) {
    if (results.some((result) => result.name === repair.name)) {
      continue;
    }
    lines.push(`[office-validation] ${repair.name}`);
    lines.push('[office-validation]   automatic PowerPoint repair failed');
    lines.push('[office-validation]     -> Rewrite the presentation and run validation again.');
  }

  return lines.join('\n') + '\n';
}
