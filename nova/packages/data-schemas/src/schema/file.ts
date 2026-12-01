import mongoose, { Schema } from 'mongoose';
import { FileContext, FileSources } from 'librechat-data-provider';
import type { IMongoFile } from '~/types';

const file: Schema<IMongoFile> = new Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      required: true,
    },
    conversationId: {
      type: String,
      ref: 'Conversation',
      index: true,
    },
    messageId: {
      type: String,
      index: true,
    },
    file_id: {
      type: String,
      index: true,
      required: true,
    },
    temp_file_id: {
      type: String,
    },
    bytes: {
      type: Number,
      required: true,
    },
    filename: {
      type: String,
      required: true,
    },
    filepath: {
      type: String,
      required: true,
    },
    storageKey: {
      type: String,
    },
    storageRegion: {
      type: String,
    },
    object: {
      type: String,
      required: true,
      default: 'file',
    },
    embedded: {
      type: Boolean,
    },
    type: {
      type: String,
      required: true,
    },
    text: {
      type: String,
    },
    textTokens: {
      /* Token count of `text` for agent File Context files. Lets the builder show context
       * usage and the upload route enforce the budget without reloading the full text. */
      type: Number,
      min: 0,
    },
    textFormat: {
      /* 'html' when the backend produced a sanitized HTML preview
       * (office-type CDN/mammoth output), 'text' for plain-text
       * extracts (RAG / pdf-parse / mammoth.extractRawText). Clients
       * gate office-bucket routing on textFormat === 'html' to
       * prevent injecting RAG-extracted plain text into the iframe
       * as HTML. See Codex P1 review on PR #12934. */
      type: String,
      enum: ['html', 'text'],
    },
    status: {
      /* Deferred-preview code-execution flow: the immediate persist
       * step writes the record with 'pending'; the background render
       * (HTML extraction) updates to 'ready' or 'failed'. Absent on
       * legacy records and on file kinds that never expect a preview. */
      type: String,
      enum: ['pending', 'ready', 'failed'],
      index: true,
    },
    previewError: {
      type: String,
      /* Bounded to short machine-readable reasons (`'timeout'`,
       * `'parser-error'`, `'orphaned'`, `'unexpected'`). Cap prevents a
       * future codepath from accidentally persisting a stack trace or
       * full error message — would bloat documents and ship a wall of
       * text into the UI tooltip. */
      maxlength: 200,
    },
    previewRevision: {
      /* Generation marker for the deferred-preview lifecycle. Stamped
       * by the immediate persist step on every emit (each new emit
       * gets a fresh UUID); the deferred preview render's `updateFile`
       * only commits when the marker still matches what it was when
       * extraction started. Without this, two turns reusing the same
       * `(filename, conversationId)` share a `file_id`, and an older
       * render finishing after a newer one would silently overwrite
       * the newer record with stale `text`/`status`. (Codex P1 review
       * on PR #12957.) */
      type: String,
    },
    previewKind: {
      type: String,
      enum: ['html', 'presentation-pdf'],
    },
    previewVersion: {
      type: Number,
      min: 1,
    },
    renderedPreview: {
      type: new Schema(
        {
          type: { type: String, enum: ['application/pdf'], required: true },
          source: { type: String, required: true },
          filepath: { type: String, required: true },
          storageKey: String,
          storageRegion: String,
          bytes: { type: Number, required: true },
          version: { type: Number, required: true },
          createdAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: undefined,
    },
    context: {
      type: String,
    },
    usage: {
      type: Number,
      required: true,
      default: 0,
    },
    source: {
      type: String,
      default: FileSources.local,
    },
    model: {
      type: String,
    },
    width: Number,
    height: Number,
    metadata: {
      originalFile: {
        filename: String,
        bytes: Number,
        type: { type: String },
      },
      fileIdentifier: String,
      detectedClassification: String,
      classificationSourceKey: String,
      classificationRawValue: String,
      classificationPolicyId: String,
      classificationAccess: Boolean,
      chatClassification: String,
      msipLabelGuid: String,
      msipLabelName: String,
      msipLabelEnabled: Boolean,
      unrecognizedLabel: Boolean,
      classificationInheritedFrom: String,
      policySuite: String,
      collectiveAgreements: String,
      pageId: String,
      chunkId: String,
      chunkIndex: Number,
      chunkCount: Number,
      canonicalUrl: String,
      citationTitle: String,
      language: String,
      contentHash: String,
      artifactPath: String,
      workspacePath: String,
      displayName: String,
      fileRole: {
        type: String,
        enum: ['deliverable', 'supporting', 'temporary', 'unclassified'],
      },
      artifactId: String,
      artifactVersion: Number,
      generationStatus: {
        type: String,
        enum: ['complete', 'incomplete'],
      },
      publishedMessageId: String,
      publishedToolCallId: String,
      versions: {
        type: [
          new Schema(
            {
              version: { type: Number, required: true },
              contentHash: { type: String, required: true },
              bytes: { type: Number, required: true },
              createdAt: { type: String, required: true },
            },
            { _id: false },
          ),
        ],
        default: undefined,
      },
      codeEnvRef: {
        type: new Schema(
          {
            kind: {
              type: String,
              enum: ['skill', 'agent', 'user'],
              required: true,
            },
            id: { type: String, required: true },
            storage_session_id: { type: String, required: true },
            file_id: { type: String, required: true },
            version: { type: Number },
          },
          { _id: false },
        ),
        default: undefined,
      },
      guardrailRelease: {
        type: new Schema(
          {
            version: { type: Number, required: true },
            contentHash: { type: String, required: true },
            sourceHash: { type: String, required: true },
            bytes: { type: Number, required: true },
            classification: {
              type: String,
              enum: ['unclassified', 'protected_b'],
              required: true,
            },
            screenedAt: { type: String, required: true },
          },
          { _id: false },
        ),
        default: undefined,
      },
      /* Never an approval: records that a code-execution output was produced unscreened while
       * the Admin Center had screening off for its classification (see
       * `GeneratedFileUnscreenedRelease` in @librechat/api). */
      guardrailUnscreened: {
        type: new Schema(
          {
            version: { type: Number, required: true },
            contentHash: { type: String, required: true },
            sourceHash: { type: String, required: true },
            bytes: { type: Number, required: true },
            classification: {
              type: String,
              enum: ['unclassified', 'protected_b'],
              required: true,
            },
            reason: { type: String, enum: ['screening_disabled'], required: true },
            recordedAt: { type: String, required: true },
          },
          { _id: false },
        ),
        default: undefined,
      },
    },
    expiresAt: {
      /* Short-lived upload TTL managed by MongoDB. This is separate from
       * retention-scoped `expiredAt`, which is swept by application code
       * after storage cleanup succeeds. */
      type: Date,
      expires: 3600, // 1 hour in seconds
    },
    tenantId: {
      type: String,
      index: true,
    },
    expiredAt: {
      /* Retention deadline for persisted files. The file sweep deletes the
       * backing storage first, then removes this metadata record. */
      type: Date,
    },
  },
  {
    timestamps: true,
  },
);

file.index({ expiredAt: 1, _id: 1 });
file.index({ createdAt: 1, updatedAt: 1 });
file.index(
  { filename: 1, conversationId: 1, context: 1, tenantId: 1 },
  { unique: true, partialFilterExpression: { context: FileContext.execute_code } },
);

export default file;
