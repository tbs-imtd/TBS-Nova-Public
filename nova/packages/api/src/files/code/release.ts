import { logger } from '@librechat/data-schemas';
import { FileContext } from 'librechat-data-provider';
import type { FileScreeningContent } from '~/files/screening/extract';
import type { GuardrailScreeningPolicy } from '~/guardrails/screeningPolicy';
import type { PictureFormat } from '~/files/screening/pictures';
import {
  screeningWindows,
  fileScreeningContent,
  FILE_SCREENING_MAX_BYTES,
  FILE_SCREENING_MAX_CHARACTERS,
} from '~/files/screening/extract';
import {
  GuardrailError,
  guardrailScope,
  guardrailsEnabled,
  evaluateGuardrail,
  guardrailsDeploymentEnabled,
  guardrailScreeningOffClassification,
} from '~/guardrails/client';
import { GUARDRAIL_SCREENING_ALL_ON } from '~/guardrails/screeningPolicy';
import {
  plainTextContent,
  UnscreenableFileError,
  assertNoEncodedPayload,
} from '~/files/screening/text';
import {
  guardedToolResultRole,
  guardedToolEventsSignal,
  assertGuardrailNotCancelled,
} from '~/guardrails/tools';
import { withGuardrailOperation } from '~/guardrails/diagnostics';
import { pictureBatches, pictureFormatOf, screenablePicture } from '~/files/screening/pictures';
import { getGuardrailError } from '~/guardrails/errors';
import { classifyCodeArtifact } from './classify';
import { hashFileBytes } from './lifecycle';

/** Bumped when what an approval vouches for changes; older approvals then stop releasing. */
export const GENERATED_FILE_RELEASE_VERSION = 1;

/** Reading a File's text is bounded so a pathological PDF or package cannot hold a turn. */
const EXTRACTION_TIMEOUT_MS = 60_000;

/** Outputs that are themselves a picture (see `fileScreeningContent`). */
const PICTURE_EXTENSIONS: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'webp']);

/**
 * Types read by the complete file screening extractor: every Office part and its PNG or JPEG
 * pictures, every PDF page, annotation and metadata field, HTML as displayed, and a PNG, JPEG or
 * WebP picture. Any other type must read as text.
 */
const FULL_EXTRACTOR_EXTENSIONS: ReadonlySet<string> = new Set([
  'docx',
  'pptx',
  'xlsx',
  'pdf',
  'html',
  'htm',
  ...PICTURE_EXTENSIONS,
]);

/**
 * Proof, stored on a code-execution File, that its complete content passed Nova's guardrails
 * before anything about it was released. It binds the exact stored bytes: a later output with
 * the same name gets a new approval only after its own screen, and any byte change voids it.
 */
export type GeneratedFileRelease = {
  version: number;
  /** SHA-256 of the stored bytes (after the inherited classification stamp). */
  contentHash: string;
  /** SHA-256 of the bytes the sandbox produced, which are the bytes that were screened. */
  sourceHash: string;
  bytes: number;
  classification: 'unclassified' | 'protected_b';
  screenedAt: string;
};

/** The outcome of screening one output before its stamp, storage and release. */
export type GeneratedFileScreen = {
  sourceHash: string;
  classification: GeneratedFileRelease['classification'];
  screenedAt: string;
  /**
   * Set when the output is itself a picture, as validated before its image evaluation: its real
   * format (the one its name declares) and size. It is stored byte for byte, never converted.
   */
  picture?: { format: PictureFormat; width: number; height: number };
};

/** Bumped when what an unscreened-output record vouches for changes. */
export const GENERATED_FILE_UNSCREENED_VERSION = 1;

/**
 * Record, stored on a code-execution File produced while an administrator had turned Nova
 * screening off for its classification, that its content was NOT screened. Deliberately a
 * separate field from `GeneratedFileRelease`: it is never an approval. It binds the exact
 * stored bytes, like an approval, and releases the File only while screening stays off for
 * that same classification (`generatedFileReleaseRecord`). Once screening is turned back on
 * the File is withheld again, exactly as an output from before screening existed: Nova does
 * not screen it retroactively and never turns this record into an approval.
 */
export type GeneratedFileUnscreenedRelease = {
  version: number;
  /** SHA-256 of the stored bytes (after the inherited classification stamp). */
  contentHash: string;
  /** SHA-256 of the bytes the sandbox produced. */
  sourceHash: string;
  bytes: number;
  /** The server-resolved classification whose screening was off. */
  classification: 'unclassified' | 'protected_b';
  reason: 'screening_disabled';
  recordedAt: string;
};

/** An output produced unscreened, before its stamp and storage. */
export type GeneratedFileUnscreened = {
  sourceHash: string;
  classification: GeneratedFileUnscreenedRelease['classification'];
  recordedAt: string;
  /** As for `GeneratedFileScreen`: set only for a picture validated as its declared format. */
  picture?: GeneratedFileScreen['picture'];
};

type ReleaseCandidate = {
  file_id?: string | null;
  context?: string | null;
  bytes?: number | null;
  metadata?: {
    contentHash?: string | null;
    chatClassification?: string | null;
    guardrailRelease?: Partial<GeneratedFileRelease> | null;
    guardrailUnscreened?: Partial<GeneratedFileUnscreenedRelease> | null;
  } | null;
};

/** What authorizes releasing a File's bytes: the stored content it vouches for. */
type ReleaseRecord = { contentHash: string; bytes: number };

const SHA256_HEX = /^[0-9a-f]{64}$/;
const RELEASE_CLASSIFICATIONS: ReadonlySet<unknown> = new Set(['unclassified', 'protected_b']);

function extensionOf(name: string): string {
  const leaf = name.slice(name.lastIndexOf('/') + 1);
  const dot = leaf.lastIndexOf('.');
  return dot <= 0 ? '' : leaf.slice(dot + 1).toLowerCase();
}

/**
 * All the content a generated File holds: its text and its pictures. Office, PDF, HTML and
 * picture Files use the complete screening extractor; other types the code classifier names
 * text must decode as text. Pictures in other formats, archives, legacy binary formats and
 * anything else cannot be read and are withheld.
 */
export async function generatedFileContent(
  buffer: Buffer,
  name: string,
  mimeType: string,
): Promise<FileScreeningContent> {
  if (buffer.length > FILE_SCREENING_MAX_BYTES) {
    throw new UnscreenableFileError('limit', 'bytes');
  }
  const extension = extensionOf(name);
  if (FULL_EXTRACTOR_EXTENSIONS.has(extension)) {
    return fileScreeningContent(buffer, `file.${extension}`);
  }
  if (classifyCodeArtifact(name, mimeType) !== 'utf8-text') {
    throw new UnscreenableFileError('unreadable', 'type');
  }
  const text = plainTextContent(buffer);
  assertNoEncodedPayload(text);
  return { text, pictures: [] };
}

async function readWithin(
  buffer: Buffer,
  name: string,
  mimeType: string,
): Promise<FileScreeningContent> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new UnscreenableFileError('limit', 'timeout')),
      EXTRACTION_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([generatedFileContent(buffer, name, mimeType), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** True when the error means the File's content cannot be read, so it is withheld. */
export function isGeneratedFileWithheld(error: unknown): boolean {
  return error instanceof UnscreenableFileError;
}

/**
 * Screens the complete content of a code-execution output, exactly as the sandbox produced it
 * and before the conversation's classification is stamped into it, in the request's
 * server-resolved guardrail scope (actor, tenant, conversation and its Classification): every
 * window of its text, then its pictures (a standalone picture, or the PNG and JPEG pictures of an
 * Office package) by the image evaluation at `tool_output`, in batches within the service's image
 * bounds. Pictures are checked by their pixels for the evaluator's harm categories only: text
 * drawn inside a picture is not read.
 *
 * Returns `null` when the current work is not screened (guardrails off for the deployment, or
 * for this request's classification). Throws `GuardrailError` when a check refuses the
 * content or cannot answer, and `UnscreenableFileError` (see `isGeneratedFileWithheld`) when
 * the content cannot be read completely. Either way nothing about the File may be stored,
 * shown, attached or downloaded.
 */
export async function screenGeneratedFile({
  buffer,
  name,
  mimeType,
}: {
  buffer: Buffer;
  name: string;
  mimeType: string;
}): Promise<GeneratedFileScreen | null> {
  if (!guardrailsEnabled()) {
    return null;
  }
  const context = guardrailScope.getStore();
  if (!context) {
    throw new GuardrailError();
  }
  // Outputs are screened inside their tool call: once it is cancelled, none is released.
  const signal = guardedToolEventsSignal();
  assertGuardrailNotCancelled(signal, 'tool_output');
  const started = performance.now();
  const extension = extensionOf(name);
  const artifactType = FULL_EXTRACTOR_EXTENSIONS.has(extension) ? extension : 'other';
  let content: FileScreeningContent;
  try {
    content = await readWithin(buffer, name, mimeType);
    if (content.text.length > FILE_SCREENING_MAX_CHARACTERS) {
      throw new UnscreenableFileError('limit', 'text_limit');
    }
  } catch (error) {
    const unscreenable =
      error instanceof UnscreenableFileError
        ? error
        : new UnscreenableFileError('unreadable', 'extraction_failed');
    // Content-free: a reason and a fixed detail, never the File's name or text.
    logger.warn(
      `guardrails.generated_file.withheld reason=${unscreenable.reason} detail=${unscreenable.detail} artifact_type=${artifactType}`,
    );
    throw unscreenable;
  }
  const { text, pictures } = content;
  const windows = text.trim() ? screeningWindows(text) : [];
  // The text of a File the sandboxed Bash tool wrote is that tool's result: the document the
  // person asked for. With alerts on, a Prompt Shields hit in it is an alert, as in the call
  // that wrote it and the result that printed it; harm categories and pictures still block.
  const role = guardedToolResultRole();
  try {
    for (const window of windows) {
      if (window.trim()) {
        assertGuardrailNotCancelled(signal, 'tool_output');
        await withGuardrailOperation({ boundary: 'artifact_content' }, () =>
          evaluateGuardrail(window, 'tool_output', signal, undefined, undefined, undefined, role),
        );
      }
    }
    // The pictures alone, each evaluation within the service's image bounds.
    for (const images of pictureBatches(pictures)) {
      assertGuardrailNotCancelled(signal, 'tool_output');
      await withGuardrailOperation({ boundary: 'artifact_content' }, () =>
        evaluateGuardrail('', 'tool_output', signal, undefined, undefined, images),
      );
    }
  } catch (error) {
    const failure = getGuardrailError(error) ?? new GuardrailError();
    logger.warn(
      `guardrails.generated_file.rejected code=${failure.code} error_reference=${failure.guardrail.errorId} rule_ids=${failure.guardrail.ruleIds.join(',') || 'none'} artifact_type=${artifactType} windows=${windows.length} pictures=${pictures.length} elapsed_ms=${Math.round(performance.now() - started)}`,
    );
    throw failure;
  }
  const picture = PICTURE_EXTENSIONS.has(extension) ? pictures[0] : undefined;
  return {
    sourceHash: hashFileBytes(buffer),
    classification: context.classification,
    screenedAt: new Date().toISOString(),
    ...(picture
      ? { picture: { format: picture.format, width: picture.width, height: picture.height } }
      : {}),
  };
}

/**
 * Describes a code-execution output produced while the Admin Center has screening off for the
 * current work's server-resolved classification (`withGuardrailScreeningOff`), so it can be
 * stored with a `GeneratedFileUnscreenedRelease` instead of an approval. Nothing is evaluated.
 * A picture is validated as its declared format, without any evaluation, so it is stored byte
 * for byte like a screened one; one that does not validate gets no `picture` and is withheld.
 *
 * Returns `null` when the work is screened or the deployment runs no guardrails.
 */
export async function describeUnscreenedGeneratedFile({
  buffer,
  name,
}: {
  buffer: Buffer;
  name: string;
}): Promise<GeneratedFileUnscreened | null> {
  const classification = guardrailScreeningOffClassification();
  if (!classification) {
    return null;
  }
  let picture: GeneratedFileUnscreened['picture'];
  const format = PICTURE_EXTENSIONS.has(extensionOf(name))
    ? pictureFormatOf(name, ['png', 'jpeg', 'webp'])
    : null;
  if (format) {
    try {
      const validated = await screenablePicture(buffer, format, []);
      picture = { format: validated.format, width: validated.width, height: validated.height };
    } catch {
      picture = undefined;
    }
  }
  return {
    sourceHash: hashFileBytes(buffer),
    classification,
    recordedAt: new Date().toISOString(),
    ...(picture ? { picture } : {}),
  };
}

/** The unscreened-output record to store with the File, bound to the bytes actually stored. */
export function buildGeneratedFileUnscreenedRelease(
  unscreened: GeneratedFileUnscreened,
  storedBuffer: Buffer,
): GeneratedFileUnscreenedRelease {
  return {
    version: GENERATED_FILE_UNSCREENED_VERSION,
    contentHash: hashFileBytes(storedBuffer),
    sourceHash: unscreened.sourceHash,
    bytes: storedBuffer.length,
    classification: unscreened.classification,
    reason: 'screening_disabled',
    recordedAt: unscreened.recordedAt,
  };
}

/** The approval to store with the File, bound to the bytes actually stored. */
export function buildGeneratedFileRelease(
  screen: GeneratedFileScreen,
  storedBuffer: Buffer,
): GeneratedFileRelease {
  return {
    version: GENERATED_FILE_RELEASE_VERSION,
    contentHash: hashFileBytes(storedBuffer),
    sourceHash: screen.sourceHash,
    bytes: storedBuffer.length,
    classification: screen.classification,
    screenedAt: screen.screenedAt,
  };
}

/**
 * Code-execution Files need a release record to be released while the deployment runs
 * guardrails. Deployment-wide, never per request: work whose classification has screening off
 * still releases only a File with an approval or an unscreened record that policy allows.
 */
export function generatedFileReleaseRequired(file: ReleaseCandidate | null | undefined): boolean {
  return file?.context === FileContext.execute_code && guardrailsDeploymentEnabled();
}

/**
 * The per-classification switch applied when a caller passes none: screened everywhere except
 * the classification the current work runs unscreened in (`withGuardrailScreeningOff`). Read
 * paths outside a chat request pass the switch they read, or get this fail-closed all-on value.
 */
function currentScreeningPolicy(): GuardrailScreeningPolicy {
  const off = guardrailScreeningOffClassification();
  return off ? { ...GUARDRAIL_SCREENING_ALL_ON, [off]: false } : GUARDRAIL_SCREENING_ALL_ON;
}

/**
 * The File's unscreened-output record when policy lets it release the File: valid, bound to
 * the stored bytes, made under the File's own stamped classification, and screening still off
 * for that classification. Otherwise `null`.
 */
function unscreenedReleaseRecord(
  file: ReleaseCandidate | null | undefined,
  screening: GuardrailScreeningPolicy,
): ReleaseRecord | null {
  const record = file?.metadata?.guardrailUnscreened;
  if (
    record == null ||
    record.version !== GENERATED_FILE_UNSCREENED_VERSION ||
    record.reason !== 'screening_disabled' ||
    typeof record.contentHash !== 'string' ||
    !SHA256_HEX.test(record.contentHash) ||
    record.contentHash !== file?.metadata?.contentHash ||
    typeof record.sourceHash !== 'string' ||
    !SHA256_HEX.test(record.sourceHash) ||
    typeof record.bytes !== 'number' ||
    !Number.isSafeInteger(record.bytes) ||
    record.bytes !== file?.bytes ||
    (record.classification !== 'unclassified' && record.classification !== 'protected_b') ||
    record.classification !== file?.metadata?.chatClassification ||
    typeof record.recordedAt !== 'string' ||
    Number.isNaN(Date.parse(record.recordedAt))
  ) {
    return null;
  }
  // Only a resolved `false` releases: any other answer withholds.
  return screening[record.classification] === false
    ? { contentHash: record.contentHash, bytes: record.bytes }
    : null;
}

/**
 * What authorizes releasing a File's bytes now: its current approval, or else its unscreened
 * record while `screening` (the per-classification switch read for this request) still has
 * screening off for the File's classification. `null` when neither applies.
 */
export function generatedFileReleaseRecord(
  file: ReleaseCandidate | null | undefined,
  screening: GuardrailScreeningPolicy = currentScreeningPolicy(),
): ReleaseRecord | null {
  const release = file?.metadata?.guardrailRelease;
  if (hasGeneratedFileRelease(file) && release?.contentHash && release.bytes != null) {
    return { contentHash: release.contentHash, bytes: release.bytes };
  }
  return unscreenedReleaseRecord(file, screening);
}

/** Whether any File carries an unscreened-output record, so a read path needs the live switch. */
export function hasGeneratedFileUnscreenedRecord(
  files: ReadonlyArray<ReleaseCandidate | null | undefined>,
): boolean {
  return files.some((file) => file?.metadata?.guardrailUnscreened != null);
}

/**
 * True when the record carries a current, complete approval for the bytes it describes. A
 * record written before screening existed, or while guardrails were off, has none and stays
 * withheld; so does one whose approval is incomplete or malformed.
 *
 * Classification boundary: the approval names the Classification the content was screened
 * in. Content screened under Protected B rules but labelled Unclassified on the record would be
 * released below the rules it passed, so that pairing is refused. The reverse (screened as
 * Unclassified, the stricter screen, then labelled Protected B from the conversation) stays
 * released: an owner's historical Protected B outputs are not revoked without a policy.
 */
export function hasGeneratedFileRelease(file: ReleaseCandidate | null | undefined): boolean {
  const release = file?.metadata?.guardrailRelease;
  if (
    release == null ||
    release.version !== GENERATED_FILE_RELEASE_VERSION ||
    typeof release.contentHash !== 'string' ||
    !SHA256_HEX.test(release.contentHash) ||
    release.contentHash !== file?.metadata?.contentHash ||
    typeof release.sourceHash !== 'string' ||
    !SHA256_HEX.test(release.sourceHash) ||
    !Number.isSafeInteger(release.bytes) ||
    release.bytes !== file?.bytes ||
    !RELEASE_CLASSIFICATIONS.has(release.classification) ||
    typeof release.screenedAt !== 'string' ||
    Number.isNaN(Date.parse(release.screenedAt))
  ) {
    return false;
  }
  return !(
    release.classification === 'protected_b' &&
    file?.metadata?.chatClassification === 'unclassified'
  );
}

/**
 * Whether anything about the File (bytes, preview, text, attachment) may be released.
 * `screening` is the per-classification switch read for this request
 * (`generatedFileReleaseRecord`).
 */
export function canReleaseGeneratedFile(
  file: ReleaseCandidate | null | undefined,
  screening?: GuardrailScreeningPolicy,
): boolean {
  return !generatedFileReleaseRequired(file) || generatedFileReleaseRecord(file, screening) != null;
}

/**
 * What is inspected before a generated File's record is announced (its attachment event, its
 * publication): the record without its extracted `text` when the record holds a current
 * approval. That text is derived from the approved bytes, every window of which was screened
 * when the File was produced (`screenGeneratedFile`); inspecting it again as part of a JSON
 * record only repeats that decision on different window boundaries. The name, paths and
 * metadata are not covered by the approval and stay inspected. A record without a current
 * approval is returned whole, so nothing unscreened is exempted.
 */
export function generatedFileAnnouncementView<T extends ReleaseCandidate>(
  file: T,
): T | Omit<T, 'text'> {
  if (!generatedFileReleaseRequired(file) || !hasGeneratedFileRelease(file)) {
    return file;
  }
  const { text: _text, ...announced } = file as T & { text?: unknown };
  return announced as Omit<T, 'text'>;
}

/**
 * Reads a stored code-execution File and returns its bytes only when they are exactly the
 * approved content, so an object overwritten after approval is never served. Reading stops
 * past the approved size. Returns `null` when the File may not be released.
 */
export async function readApprovedGeneratedFile(
  stream: AsyncIterable<Buffer | Uint8Array | string>,
  file: ReleaseCandidate | null | undefined,
  screening?: GuardrailScreeningPolicy,
): Promise<Buffer | null> {
  const record = generatedFileReleaseRecord(file, screening);
  if (!record) {
    return null;
  }
  const approvedBytes = record.bytes;
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += bytes.length;
      if (total > approvedBytes) {
        return null;
      }
      chunks.push(bytes);
    }
  } catch {
    return null;
  }
  const buffer = Buffer.concat(chunks, total);
  return isApprovedGeneratedFileContent(file, buffer, screening) ? buffer : null;
}

/** The sandbox fallback URL older records point at; it is never served while guardrails are on. */
const CODE_DOWNLOAD_PATH = /\/api\/files\/code\/download\//;

/** An absolute or protocol-relative URL: a storage location outside Nova's own routes. */
const EXTERNAL_URL = /^\s*(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i;

/** Whether a stored path is a URL outside Nova's routes, such as a signed storage URL. */
export function isExternalFileURL(value: unknown): value is string {
  return typeof value === 'string' && EXTERNAL_URL.test(value);
}

/**
 * Nova's authenticated route for a File's bytes. For a code-execution output it serves only
 * the exact approved content (`readApprovedGeneratedFile`), unlike a storage URL, which is
 * signed for a mutable object and cannot be checked once issued.
 */
export function generatedFileContentPath(fileId: string): string {
  return `/api/files/${encodeURIComponent(fileId)}/content`;
}

type ReleaseLocation = {
  file_id?: string | null;
  filepath?: string | null;
  preview?: string | null;
};

/**
 * Replaces a storage URL (S3 or CloudFront signed, or any other absolute URL) on an approved
 * code-execution output with Nova's verifying route, so no outward record or attachment hands
 * out a direct link to its stored object. Nova-relative paths are kept.
 */
function withoutStorageURL<T extends ReleaseLocation>(file: T): T {
  const fileId = file.file_id;
  if (!fileId || (!isExternalFileURL(file.filepath) && !isExternalFileURL(file.preview))) {
    return file;
  }
  const next: T = { ...file };
  if (isExternalFileURL(file.filepath)) {
    next.filepath = generatedFileContentPath(fileId);
  }
  if (isExternalFileURL(file.preview)) {
    next.preview = generatedFileContentPath(fileId);
  }
  return next;
}

/**
 * The File records that may be listed for a user while guardrails are on: code-execution
 * outputs without a current approval are dropped, and approved ones never carry a storage URL.
 * Every other record is returned unchanged; a no-op with guardrails off.
 */
export function withholdUnreleasedCodeFiles<T extends ReleaseCandidate & ReleaseLocation>(
  files: T[],
  screening?: GuardrailScreeningPolicy,
): T[] {
  if (!guardrailsDeploymentEnabled()) {
    return files;
  }
  const released: T[] = [];
  for (const file of files) {
    if (!generatedFileReleaseRequired(file)) {
      released.push(file);
    } else if (generatedFileReleaseRecord(file, screening)) {
      released.push(withoutStorageURL(file));
    }
  }
  return released;
}

/** An outward copy of one File record (download metadata), without a storage URL if guarded. */
export function releasedCodeFileMetadata<T extends ReleaseCandidate & ReleaseLocation>(file: T): T {
  return generatedFileReleaseRequired(file) ? withoutStorageURL(file) : file;
}

type ReleaseAttachment = {
  file_id?: string | null;
  filepath?: string | null;
  preview?: string | null;
  context?: string | null;
};

/**
 * Removes code-execution attachments that may not be released from loaded messages: those whose
 * record lacks a current approval or is gone, and sandbox fallback links. Released ones never
 * carry a storage URL. `files` are the requesting user's code-execution records for the
 * attachments. A no-op with guardrails off.
 */
export function withholdUnreleasedCodeAttachments<
  TAttachment extends ReleaseAttachment,
  TMessage extends { attachments?: TAttachment[] | null },
>(
  messages: TMessage[],
  files: Array<ReleaseCandidate & { file_id?: string }> | null,
  screening?: GuardrailScreeningPolicy,
): TMessage[] {
  if (!guardrailsDeploymentEnabled()) {
    return messages;
  }
  const known = new Set<string>();
  const released = new Set<string>();
  for (const file of files ?? []) {
    if (!file?.file_id) {
      continue;
    }
    known.add(file.file_id);
    if (generatedFileReleaseRecord(file, screening)) {
      released.add(file.file_id);
    }
  }
  const isCodeOutput = (attachment: TAttachment): boolean => {
    const fileId = attachment?.file_id;
    return (
      attachment?.context === FileContext.execute_code || (fileId != null && known.has(fileId))
    );
  };
  const isReleased = (attachment: TAttachment): boolean => {
    if (typeof attachment?.filepath === 'string' && CODE_DOWNLOAD_PATH.test(attachment.filepath)) {
      return false;
    }
    const fileId = attachment?.file_id;
    return !isCodeOutput(attachment) || (fileId != null && released.has(fileId));
  };
  return messages.map((message) => {
    const attachments = message?.attachments;
    if (!attachments?.length) {
      return message;
    }
    let changed = false;
    const kept: TAttachment[] = [];
    for (const attachment of attachments) {
      if (!isReleased(attachment)) {
        changed = true;
        continue;
      }
      const outward = isCodeOutput(attachment) ? withoutStorageURL(attachment) : attachment;
      changed ||= outward !== attachment;
      kept.push(outward);
    }
    return changed ? { ...message, attachments: kept } : message;
  });
}

/**
 * The approval a shared-link snapshot is pinned to: the approved content hash of the File when
 * it was shared. Stored with the snapshot so a later approved version under the same id (a
 * same-named output overwrites in place) is never served through an older link.
 */
export function shareSnapshotReleaseHash(
  file: ReleaseCandidate | null | undefined,
): string | undefined {
  return hasGeneratedFileRelease(file)
    ? (file?.metadata?.guardrailRelease?.contentHash ?? undefined)
    : undefined;
}

/**
 * Whether a shared-link snapshot still describes the live File's approved content. Required
 * while guardrails are on for code-execution outputs; a snapshot without a pinned approval
 * (shared before pinning existed) is refused rather than assumed to be the live version.
 */
export function shareSnapshotMatchesRelease(
  snapshot: { releaseContentHash?: string | null } | null | undefined,
  liveFile: ReleaseCandidate | null | undefined,
): boolean {
  if (!generatedFileReleaseRequired(liveFile)) {
    return true;
  }
  const pinned = snapshot?.releaseContentHash;
  return (
    typeof pinned === 'string' &&
    hasGeneratedFileRelease(liveFile) &&
    pinned === liveFile?.metadata?.guardrailRelease?.contentHash
  );
}

/** Whether `buffer` is exactly the approved content, so a stale or swapped object is refused. */
export function isApprovedGeneratedFileContent(
  file: ReleaseCandidate | null | undefined,
  buffer: Buffer,
  screening?: GuardrailScreeningPolicy,
): boolean {
  const record = generatedFileReleaseRecord(file, screening);
  return (
    record != null && buffer.length === record.bytes && hashFileBytes(buffer) === record.contentHash
  );
}
