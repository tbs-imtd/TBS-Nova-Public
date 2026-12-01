import { Document, Types } from 'mongoose';
import type {
  TFile,
  CodeEnvRef,
  TChatClassification,
  TCodeArtifactGenerationStatus,
  TCodeArtifactVersion,
  TCodeFileRole,
  TDocumentClassification,
} from 'librechat-data-provider';

export type FileRetentionCursor = {
  expiredAt: Date;
  id: string;
};

export interface IMongoFile extends Omit<Document, 'model'> {
  user: Types.ObjectId;
  conversationId?: string;
  messageId?: string;
  file_id: string;
  temp_file_id?: string;
  bytes: number;
  text?: string;
  /** Token count of `text`, measured when an agent File Context file is stored. */
  textTokens?: number;
  /**
   * Format of the `text` field — `'html'` when the backend produced
   * a sanitized full-document HTML preview (e.g. office types via
   * `bufferToOfficeHtml`), `'text'` for plain-text extracts (e.g.
   * RAG mammoth/pdf-parse output), `undefined` for legacy records
   * that pre-date the field. Clients MUST treat `undefined` as
   * `'text'` and refuse to inject the value into HTML contexts —
   * otherwise plain document text containing `<script>` tags would
   * become executable markup. See Codex P1 review on PR #12934.
   */
  textFormat?: 'html' | 'text';
  /**
   * Lifecycle of the inline preview rendered from `text`. Tracks the
   * deferred-preview code-execution flow (PR #12951 follow-up): the
   * immediate persist step saves the file blob and emits the attachment
   * record with `status: 'pending'`; a background render runs HTML
   * extraction and updates the record to `'ready'` (with `text` +
   * `textFormat`) or `'failed'` (with `previewError`). Decouples the
   * agent's final response from CPU-heavy office-format rendering.
   *
   * Absent for legacy records and for files that never expect a preview
   * (RAG uploads, images, plain-text artifacts). Clients MUST treat
   * `undefined` as `'ready'` so prior-version records render normally.
   */
  status?: 'pending' | 'ready' | 'failed';
  /**
   * Short machine-readable reason when `status === 'failed'` —
   * `'timeout'`, `'parser-error'`, `'oversized'`, `'orphaned'`. UI hint
   * for tooltip text; not user-facing prose. Absent otherwise.
   */
  previewError?: string;
  /**
   * Generation marker for the deferred-preview lifecycle. The
   * immediate persist step stamps a fresh UUID on every emit; the
   * deferred render's update only commits when the marker still
   * matches. Guards against an older render overwriting a newer
   * record on cross-turn filename reuse. Absent for legacy records
   * and for files that never expect a preview.
   */
  previewRevision?: string;
  previewKind?: 'html' | 'presentation-pdf';
  previewVersion?: number;
  renderedPreview?: {
    type: 'application/pdf';
    source: string;
    filepath: string;
    storageKey?: string;
    storageRegion?: string;
    bytes: number;
    version: number;
    createdAt: Date;
  };
  filename: string;
  filepath: string;
  storageKey?: string;
  storageRegion?: string;
  object: 'file';
  embedded?: boolean;
  type: string;
  context?: string;
  usage: number;
  source: string;
  model?: string;
  width?: number;
  height?: number;
  metadata?: {
    originalFile?: NonNullable<TFile['metadata']>['originalFile'];
    fileIdentifier?: string;
    detectedClassification?: TDocumentClassification;
    classificationSourceKey?: string;
    classificationRawValue?: string;
    classificationPolicyId?: string;
    classificationAccess?: boolean;
    chatClassification?: TChatClassification;
    msipLabelGuid?: string;
    msipLabelName?: string;
    msipLabelEnabled?: boolean;
    unrecognizedLabel?: boolean;
    classificationInheritedFrom?: 'conversation';
    policySuite?: string;
    collectiveAgreements?: string;
    pageId?: string;
    chunkId?: string;
    chunkIndex?: number;
    chunkCount?: number;
    canonicalUrl?: string;
    citationTitle?: string;
    language?: string;
    contentHash?: string;
    /** Original relative path reported by the code environment before storage sanitization. */
    artifactPath?: string;
    workspacePath?: string;
    displayName?: string;
    fileRole?: TCodeFileRole;
    artifactId?: string;
    artifactVersion?: number;
    versions?: TCodeArtifactVersion[];
    generationStatus?: TCodeArtifactGenerationStatus;
    publishedMessageId?: string;
    publishedToolCallId?: string;
    /**
     * Code-environment cache pointer for files re-uploadable to
     * codeapi (chat attachments, agent tool resources, code-output
     * files). Carries the resource kind + identity so codeapi can
     * derive the sessionKey explicitly.
     */
    codeEnvRef?: CodeEnvRef;
    /**
     * Guardrail approval of a code-execution output's complete content, bound to the stored
     * bytes. Without a current one the File is withheld while guardrails are on.
     */
    guardrailRelease?: {
      version: number;
      contentHash: string;
      sourceHash: string;
      bytes: number;
      classification: 'unclassified' | 'protected_b';
      screenedAt: string;
    };
    /**
     * Never an approval: a code-execution output produced unscreened while the Admin Center
     * had screening off for `classification`, bound to the stored bytes. It releases the File
     * only while screening stays off for that classification.
     */
    guardrailUnscreened?: {
      version: number;
      contentHash: string;
      sourceHash: string;
      bytes: number;
      classification: 'unclassified' | 'protected_b';
      reason: 'screening_disabled';
      recordedAt: string;
    };
  };
  expiresAt?: Date;
  expiredAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  tenantId?: string;
}
