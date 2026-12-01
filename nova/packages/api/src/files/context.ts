import { logger } from '@librechat/data-schemas';
import { FileSources, mergeFileConfig } from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { AssembledDocumentContext, DocumentBodySpan } from '~/guardrails/documents';
import type { TokenCountFn } from '~/utils/text';
import type { ServerRequest } from '~/types';
import { assembleDocumentContext } from '~/guardrails/documents';
import { processTextWithTokenLimit } from '~/utils/text';

/**
 * Largest share of an agent's input budget that File Context text may occupy. The remainder is
 * left for instructions, tool definitions, and the conversation, so a run can never be starved
 * by its own reference documents.
 */
export const AGENT_CONTEXT_BUDGET_RATIO = 0.6;

export const AGENT_CONTEXT_OVER_BUDGET_CODE = 'upload_agent_context_over_budget';

/** Closes the fenced block that `extractFileContext` opens around the rendered documents. */
export const FILE_CONTEXT_CLOSING_FENCE = '\n```';

type AgentContextFile = Pick<IMongoFile, 'file_id' | 'source' | 'text' | 'textTokens'>;

/** Raised when a File Context upload would push an agent past its combined token ceiling. */
export class AgentContextBudgetError extends Error {
  readonly code = AGENT_CONTEXT_OVER_BUDGET_CODE;
  readonly limitTokens: number;
  readonly usedTokens: number;
  readonly fileTokens: number;

  constructor({
    limitTokens,
    usedTokens,
    fileTokens,
  }: {
    limitTokens: number;
    usedTokens: number;
    fileTokens: number;
  }) {
    super(
      `File Context limit exceeded: this file needs ${fileTokens} tokens, ${usedTokens} of ${limitTokens} are already used.`,
    );
    this.name = 'AgentContextBudgetError';
    this.limitTokens = limitTokens;
    this.usedTokens = usedTokens;
    this.fileTokens = fileTokens;
  }
}

/**
 * Share of a model's input budget that File Context text may occupy at run time, or
 * `undefined` when the budget is unknown. Only the model bounds a run: the configured upload
 * ceiling never truncates files an existing agent already holds.
 */
export function resolveRuntimeContextTokenLimit(
  maxContextTokens?: number | null,
): number | undefined {
  if (maxContextTokens == null || !Number.isFinite(maxContextTokens) || maxContextTokens <= 0) {
    return undefined;
  }
  return Math.floor(maxContextTokens * AGENT_CONTEXT_BUDGET_RATIO);
}

/**
 * Resolves the combined token ceiling for an agent's File Context uploads.
 * The configured ceiling applies, tightened to a share of the agent's actual input budget when
 * that is known. Returns `undefined` when neither bound applies.
 */
export function resolveAgentContextTokenLimit({
  req,
  maxContextTokens,
}: {
  req?: ServerRequest;
  maxContextTokens?: number | null;
}): number | undefined {
  const configured = mergeFileConfig(req?.config?.fileConfig).agentContextTokenLimit;
  const bounds: number[] = [];
  if (configured != null && configured > 0) {
    bounds.push(configured);
  }
  const modelShare = resolveRuntimeContextTokenLimit(maxContextTokens);
  if (modelShare != null) {
    bounds.push(modelShare);
  }
  return bounds.length > 0 ? Math.min(...bounds) : undefined;
}

/**
 * Checks a new File Context document against the agent's ceiling before it is stored.
 * Existing files without a stored count (uploaded before counts were recorded) are measured
 * from their text, so callers must load `text` for those.
 *
 * @throws {AgentContextBudgetError} when the new text does not fit in the remaining budget
 */
export async function assertAgentContextBudget({
  textTokens,
  existingFiles,
  tokenLimit,
  tokenCountFn,
}: {
  textTokens: number;
  existingFiles: AgentContextFile[];
  tokenLimit?: number;
  tokenCountFn: TokenCountFn;
}): Promise<void> {
  let usedTokens = 0;

  for (const file of existingFiles) {
    if (file.source !== FileSources.text) {
      continue;
    }
    if (typeof file.textTokens === 'number') {
      usedTokens += file.textTokens;
      continue;
    }
    usedTokens += await tokenCountFn(file.text ?? '');
  }

  if (tokenLimit != null && tokenLimit > 0 && usedTokens + textTokens > tokenLimit) {
    throw new AgentContextBudgetError({
      limitTokens: tokenLimit,
      usedTokens,
      fileTokens: textTokens,
    });
  }
}

/**
 * Extracts text context from attachments and returns formatted text.
 * This handles text that was already extracted from files (OCR, transcriptions, document text, etc.)
 * @param params - The parameters object
 * @param params.attachments - Array of file attachments
 * @param params.req - Express request object for config access
 * @param params.tokenCountFn - Function to count tokens in text
 * @param params.totalTokenLimit - Optional ceiling across all attachments. Files are kept in
 *   order; the one that crosses the ceiling is truncated and any after it are left out.
 * @returns The formatted file context text, or undefined if no text found
 */
export async function extractFileContext({
  attachments,
  req,
  tokenCountFn,
  totalTokenLimit,
}: {
  attachments: IMongoFile[];
  req?: ServerRequest;
  tokenCountFn: TokenCountFn;
  totalTokenLimit?: number;
}): Promise<string | undefined> {
  return (await extractFileContextDocuments({ attachments, req, tokenCountFn, totalTokenLimit }))
    ?.text;
}

/**
 * Renders file context exactly as `extractFileContext` and records where each document body
 * was written, for guardrail window planning (`guardrails/documents.ts`). The offsets come from
 * this rendering, never from the document text. `documents` is absent when no body qualifies.
 */
export async function extractFileContextDocuments({
  attachments,
  req,
  tokenCountFn,
  totalTokenLimit,
}: {
  attachments: IMongoFile[];
  req?: ServerRequest;
  tokenCountFn: TokenCountFn;
  totalTokenLimit?: number;
}): Promise<{ text: string; documents?: AssembledDocumentContext } | undefined> {
  if (!attachments || attachments.length === 0) {
    return undefined;
  }

  const fileConfig = mergeFileConfig(req?.config?.fileConfig);
  const fileTokenLimit = req?.body?.fileTokenLimit ?? fileConfig.fileTokenLimit;

  if (!fileTokenLimit) {
    // If no token limit, return undefined (no processing)
    return undefined;
  }

  const hasTotalLimit = totalTokenLimit != null && totalTokenLimit > 0;
  let remainingTokens = hasTotalLimit ? totalTokenLimit : Infinity;
  let resultText = '';
  const bodies: DocumentBodySpan[] = [];

  for (const file of attachments) {
    const source = file.source ?? FileSources.local;
    if (source === FileSources.text && file.text) {
      const header = `${!resultText ? 'Attached document(s):\n```md' : '\n\n---\n\n'}# "${file.filename}"\n`;
      if (hasTotalLimit) {
        remainingTokens -= await tokenCountFn(header + (resultText ? '\n' : '\n\n```'));
      }
      if (remainingTokens <= 0) {
        logger.warn(
          `[extractFileContext] File ${file.file_id} left out: the ${totalTokenLimit}-token context ceiling is already used`,
        );
        break;
      }

      const cutByCeiling = remainingTokens < fileTokenLimit;
      const {
        text: limitedText,
        tokenCount,
        wasTruncated,
      } = await processTextWithTokenLimit({
        text: file.text,
        tokenLimit: Math.min(fileTokenLimit, remainingTokens),
        tokenCountFn,
      });
      // Truncation undershoots slightly; a file cut by the ceiling ends the budget so the
      // leftover tokens do not admit a meaningless sliver of the next document.
      remainingTokens = wasTruncated && cutByCeiling ? 0 : remainingTokens - tokenCount;

      if (wasTruncated) {
        logger.debug(
          `[extractFileContext] Text content truncated for file: ${file.filename} due to token limits`,
        );
      }

      resultText += header;
      bodies.push({ start: resultText.length, end: resultText.length + limitedText.length });
      resultText += `${limitedText}\n`;
    }
  }

  if (resultText) {
    resultText += FILE_CONTEXT_CLOSING_FENCE;
    const documents = assembleDocumentContext(resultText, bodies);
    return documents ? { text: resultText, documents } : { text: resultText };
  }

  return undefined;
}
