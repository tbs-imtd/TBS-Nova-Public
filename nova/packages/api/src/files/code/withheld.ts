import { logger } from '@librechat/data-schemas';
import { stripCodeSessionFileSummary } from '@librechat/agents';
import type { UnscreenableFileError } from '~/files/screening/text';
import { guardrailOperationFields, guardrailDiagnosticReference } from '~/guardrails/diagnostics';
import { guardrailScope } from '~/guardrails/client';
import { GuardrailError } from '~/guardrails/errors';

/**
 * Why a code-execution output was withheld before screening could vouch for it: fixed labels
 * only, derived from the screening reason and the detected type, never from the File's name,
 * path or content (all of which the model controls).
 */
export const WITHHELD_OUTPUT_CATEGORIES = [
  'picture',
  'document_picture',
  'embedded_object',
  'unreadable',
  'too_large',
  'unsupported_type',
  'unavailable',
] as const;

export type WithheldOutputCategory = (typeof WITHHELD_OUTPUT_CATEGORIES)[number];

const KNOWN_CATEGORIES: ReadonlySet<unknown> = new Set(WITHHELD_OUTPUT_CATEGORIES);

/** Model-facing descriptions; fixed English strings, never derived from the outputs. */
const CATEGORY_DESCRIPTIONS: Record<WithheldOutputCategory, string> = {
  picture: 'picture Nova cannot check',
  document_picture: 'document containing a picture Nova cannot check',
  embedded_object: 'document containing an embedded object or encoded data',
  unreadable: 'unreadable or incomplete file',
  too_large: 'file too large or too complex to check',
  unsupported_type: 'unsupported file type',
  unavailable: 'file that could not be retrieved for checking',
};

const DOCUMENT_PICTURE_DETAILS: ReadonlySet<string> = new Set([
  'image',
  'pdf_image',
  'pdf_page_without_text',
]);

const PICTURE_EXTENSION = /\.(?:png|jpe?g|gif|bmp|tiff?|webp|avif|heic|heif|ico|emf|wmf)$/i;

function isPictureOutput(mimeType: string, name: string): boolean {
  return (
    (typeof mimeType === 'string' && mimeType.startsWith('image/')) ||
    (typeof name === 'string' && PICTURE_EXTENSION.test(name))
  );
}

/**
 * The fixed category of an output whose content could not be screened completely. The detected
 * type, or failing that the name's extension, only selects between fixed labels for an
 * unreadable type (`picture` or `unsupported_type`) and for a picture carrying more than its
 * pixels and text (`picture` or `document_picture`); nothing of the name is kept.
 */
export function withheldOutputCategory(
  error: Pick<UnscreenableFileError, 'reason' | 'detail'>,
  mimeType: string,
  name = '',
): WithheldOutputCategory {
  if (error.reason === 'limit') {
    return 'too_large';
  }
  if (error.reason === 'content') {
    if (error.detail === 'picture_extra') {
      return isPictureOutput(mimeType, name) ? 'picture' : 'document_picture';
    }
    return DOCUMENT_PICTURE_DETAILS.has(error.detail) ? 'document_picture' : 'embedded_object';
  }
  if (error.detail === 'type') {
    return isPictureOutput(mimeType, name) ? 'picture' : 'unsupported_type';
  }
  return 'unreadable';
}

/**
 * Why a tool call's outputs failed closed (`guardrails.generated_file.withheld_call cause=`):
 * - `withheld_output`: an output could not be screened or retrieved, and recovery does not apply
 *   (the native provider path, a host file-authoring call, or a withheld output of unknown cause);
 * - `recovery_limit`: as `withheld_output`, after the response's recoveries were used up;
 * - `storage`, `record`, `transaction_unavailable`, `commit_uncertain`: the screened batch could
 *   not be committed (see `commitCodeOutputs`);
 * - `provider_unavailable`: a native provider's files could not be retrieved at all.
 */
export type WithheldCallCause =
  | 'withheld_output'
  | 'recovery_limit'
  | 'storage'
  | 'record'
  | 'transaction_unavailable'
  | 'commit_uncertain'
  | 'provider_unavailable';

const KNOWN_CAUSES: ReadonlySet<unknown> = new Set<WithheldCallCause>([
  'withheld_output',
  'recovery_limit',
  'storage',
  'record',
  'transaction_unavailable',
  'commit_uncertain',
  'provider_unavailable',
]);

export type WithheldCallSummary = {
  cause: WithheldCallCause;
  /** Outputs the call produced (excluding unchanged inherited inputs). */
  outputs: number;
  /** Outputs that were withheld, or the whole batch when it could not be committed. */
  withheld: number;
  /** Categories of the withheld outputs; anything unrecognized is logged as `unknown`. */
  categories?: readonly unknown[];
};

function countOf(value: unknown): number {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0;
}

/** `picture:2,unreadable:1`, in a fixed order; labels outside the fixed set count as `unknown`. */
function detailLabels(categories: readonly unknown[] | undefined): string {
  if (!categories?.length) {
    return 'none';
  }
  const counts = new Map<string, number>();
  for (const category of categories) {
    const label = KNOWN_CATEGORIES.has(category) ? (category as string) : 'unknown';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const labels: string[] = [];
  for (const label of [...WITHHELD_OUTPUT_CATEGORIES, 'unknown']) {
    const count = counts.get(label);
    if (count) {
      labels.push(`${label}:${count}`);
    }
  }
  return labels.join(',');
}

function correlationField(): string {
  return `correlation_id=${guardrailDiagnosticReference(guardrailScope.getStore()?.correlation_id)}`;
}

/**
 * The failure for code-execution outputs that are not released: an output that could not be
 * screened completely (a picture, an unsupported type, an oversized File or an extraction
 * failure) when no recovery applies, or a screened batch that could not be committed. It fails
 * the tool call like a refusal, so the model cannot describe a File that does not exist, and the
 * client shows the localized withheld-file message (`reason: 'file_withheld'`).
 *
 * With a summary, logs one content-free line carrying the `error_reference` the user sees.
 */
export function generatedFileWithheldError(summary?: WithheldCallSummary): GuardrailError {
  const failure = new GuardrailError();
  failure.guardrail.reason = 'file_withheld';
  if (summary) {
    const cause = KNOWN_CAUSES.has(summary.cause) ? summary.cause : 'withheld_output';
    logger.warn(
      `guardrails.generated_file.withheld_call cause=${cause} outputs=${countOf(summary.outputs)} withheld=${countOf(summary.withheld)} details=${detailLabels(summary.categories)}${guardrailOperationFields()} ${correlationField()} error_reference=${failure.guardrail.errorId}`,
    );
  }
  return failure;
}

/**
 * Internal marker: every withheld output of one Code Interpreter call was withheld only because
 * its content could not be read, screened or retrieved for screening, and nothing of the call
 * was stored, recorded, attached or emitted. The tool executor may then return the call to the
 * model with a fixed notice instead of failing the response (`recoverWithheldCodeOutputs`).
 *
 * It is a `GuardrailError` with the public `file_withheld` reason, so wherever it is not
 * recovered it fails closed exactly like `generatedFileWithheldError`. Its counts are never
 * serialized (`toJSON` sends only the code and the public guardrail details).
 */
export class RecoverableGeneratedFileWithheldError extends GuardrailError {
  readonly outputs: number;
  readonly categories: readonly WithheldOutputCategory[];

  constructor(outputs: number, categories: readonly WithheldOutputCategory[]) {
    super();
    this.guardrail.reason = 'file_withheld';
    this.outputs = outputs;
    this.categories = Object.freeze([...categories]);
  }
}

/**
 * The failure for a tool call whose outputs include withheld ones (`{ withheld: true }`).
 * Recoverable only when the caller allows it and every withheld output names a known category;
 * otherwise the call fails closed and the failure is logged with its error reference.
 */
export function generatedFilesWithheldError({
  outputs,
  categories,
  recoverable,
}: {
  outputs: number;
  categories: readonly unknown[];
  recoverable: boolean;
}): GuardrailError {
  const known = categories.every((category) => KNOWN_CATEGORIES.has(category));
  if (recoverable && known && categories.length > 0) {
    return new RecoverableGeneratedFileWithheldError(
      countOf(outputs),
      categories as readonly WithheldOutputCategory[],
    );
  }
  return generatedFileWithheldError({
    cause: 'withheld_output',
    outputs,
    withheld: categories.length,
    categories,
  });
}

/** Recoveries allowed in one response; past it, a withheld call fails closed as before. */
export const MAX_WITHHELD_OUTPUT_RECOVERIES = 3;

/** Per-response recovery count. Create one per tool executor (one request), never globally. */
export type WithheldOutputRecoveries = { used: number };

export function createWithheldOutputRecoveries(): WithheldOutputRecoveries {
  return { used: 0 };
}

/**
 * The fixed model-facing notice: counts and fixed category descriptions only. It states facts
 * and gives no orders: a tool result is inspected as an untrusted document, where imperative
 * text reads as an injected instruction. What the model must do with it is in the Work prompt
 * (`WORK_MODE_PROMPT` in `agents/novaPrompts.ts`).
 */
export function withheldOutputNotice(
  outputs: number,
  categories: readonly WithheldOutputCategory[],
): string {
  const counts = new Map<WithheldOutputCategory, number>();
  for (const category of categories) {
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const listed: string[] = [];
  for (const category of WITHHELD_OUTPUT_CATEGORIES) {
    const count = counts.get(category);
    if (count) {
      listed.push(`${CATEGORY_DESCRIPTIONS[category]}: ${count}`);
    }
  }
  return [
    `Nova notice: the files written by this call were not released. ${categories.length} of the ${Math.max(outputs, categories.length)} files it produced could not be completely checked by Nova's required safety checks (${listed.join('; ')}).`,
    'No file from this call was saved, attached or shown to the user, including its files that would have passed.',
    'Files Nova can check and release: plain PNG, JPEG or WebP pictures (one frame, no EXIF data); DOCX, XLSX or PPTX files whose pictures are plain PNG or JPEG and whose only embedded objects are native charts; PDF files without pictures; text and CSV.',
    'Files under /tmp or /mnt/data/.nova-tmp are scratch: they are never checked or released.',
  ].join(' ');
}

/**
 * Rethrows a tool-end failure where no recovery applies: any error unchanged, and the
 * recoverable marker as a plain `file_withheld` failure logged with its error reference, so the
 * marker never leaves the tool executor.
 */
export function rethrowWithheldCodeOutputs(error: unknown): never {
  if (error instanceof RecoverableGeneratedFileWithheldError) {
    throw generatedFileWithheldError({
      cause: 'withheld_output',
      outputs: error.outputs,
      withheld: error.categories.length,
      categories: error.categories,
    });
  }
  throw error;
}

/**
 * Resolves a tool-end failure for a Code Interpreter call. Returns the fixed notice when `error`
 * is exactly the recoverable marker and the response has a recovery left, and logs
 * `guardrails.generated_file.withheld_recovered`. Otherwise throws: any other error unchanged,
 * and a recoverable one past the limit as a plain `file_withheld` failure logged with its error
 * reference (`cause=recovery_limit`).
 */
export function recoverWithheldCodeOutputs(
  error: unknown,
  recoveries: WithheldOutputRecoveries,
): string {
  if (!(error instanceof RecoverableGeneratedFileWithheldError)) {
    throw error;
  }
  const { outputs, categories } = error;
  if (recoveries.used >= MAX_WITHHELD_OUTPUT_RECOVERIES) {
    throw generatedFileWithheldError({
      cause: 'recovery_limit',
      outputs,
      withheld: categories.length,
      categories,
    });
  }
  recoveries.used += 1;
  logger.warn(
    `guardrails.generated_file.withheld_recovered outputs=${outputs} withheld=${categories.length} details=${detailLabels(categories)} recovery=${recoveries.used} limit=${MAX_WITHHELD_OUTPUT_RECOVERIES}${guardrailOperationFields()} ${correlationField()}`,
  );
  return withheldOutputNotice(outputs, categories);
}

/**
 * The tool's own, already screened content followed by the notice. The SDK's trailing
 * "Generated files" summary is dropped: it says the call's files are available, which they are
 * not.
 */
export function withWithheldOutputNotice(content: unknown, notice: string): string | unknown[] {
  if (Array.isArray(content)) {
    return [...content, { type: 'text', text: notice }];
  }
  const text = typeof content === 'string' ? stripCodeSessionFileSummary(content).trimEnd() : '';
  return text ? `${text}\n\n${notice}` : notice;
}

/**
 * The call's artifact without its file list, so the SDK does not carry the withheld outputs into
 * the code session (`_injected_files` of later calls) as if they were released. The execution
 * session and any other fields stay, so the sandbox session continues.
 */
export function withoutWithheldOutputFiles(artifact: unknown): unknown {
  if (artifact == null || typeof artifact !== 'object' || Array.isArray(artifact)) {
    return artifact;
  }
  return { ...(artifact as Record<string, unknown>), files: [] };
}
