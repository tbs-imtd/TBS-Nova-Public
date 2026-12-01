import { Schema } from 'mongoose';
import { AGENT_DESCRIPTION_MAX_LENGTH } from 'librechat-data-provider';
import type { IAgent } from '~/types';

const agentSchema: Schema<IAgent> = new Schema<IAgent>(
  {
    id: {
      type: String,
      required: true,
    },
    name: {
      type: String,
    },
    name_en: {
      type: String,
    },
    name_fr: {
      type: String,
    },
    description: {
      type: String,
      maxlength: AGENT_DESCRIPTION_MAX_LENGTH,
    },
    description_en: {
      type: String,
      maxlength: AGENT_DESCRIPTION_MAX_LENGTH,
    },
    description_fr: {
      type: String,
      maxlength: AGENT_DESCRIPTION_MAX_LENGTH,
    },
    instructions: {
      type: String,
    },
    avatar: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    visualMode: {
      type: String,
      enum: ['category', 'icon', 'image'],
      default: 'category',
    },
    iconKey: {
      type: String,
      default: undefined,
      trim: true,
    },
    provider: {
      type: String,
      required: true,
    },
    model: {
      type: String,
      required: true,
    },
    model_parameters: {
      type: Object,
    },
    reasoning_effort: {
      type: String,
      default: undefined,
    },
    allow_reasoning_effort_override: {
      type: Boolean,
      default: undefined,
    },
    dataClassification: {
      type: String,
      default: 'unclassified',
      index: true,
    },
    artifacts: {
      type: String,
    },
    access_level: {
      type: Number,
    },
    recursion_limit: {
      type: Number,
    },
    tools: {
      type: [String],
      default: undefined,
    },
    skills: {
      type: [String],
      default: undefined,
    },
    skills_enabled: {
      type: Boolean,
      default: undefined,
    },
    tool_kwargs: {
      type: [{ type: Schema.Types.Mixed }],
    },
    actions: {
      type: [String],
      default: undefined,
    },
    author: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    authorName: {
      type: String,
      default: undefined,
    },
    hide_sequential_outputs: {
      type: Boolean,
    },
    end_after_tools: {
      type: Boolean,
    },
    /** @deprecated Use edges instead */
    agent_ids: {
      type: [String],
    },
    edges: {
      type: [{ type: Schema.Types.Mixed }],
      default: [],
    },
    conversation_starters: {
      type: [String],
      default: [],
    },
    conversation_starters_fr: {
      type: [String],
      default: [],
    },
    tool_resources: {
      type: Schema.Types.Mixed,
      default: {},
    },
    versions: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    category: {
      type: String,
      trim: true,
      index: true,
      default: 'general',
    },
    support_contact: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    is_promoted: {
      type: Boolean,
      default: false,
      index: true,
    },
    governance: {
      status: {
        type: String,
        enum: ['draft', 'in_review', 'published', 'archived', 'disabled', 'deleted'],
        default: 'draft',
        index: true,
      },
      isOfficial: {
        type: Boolean,
        default: false,
        index: true,
      },
      submittedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
      submittedAt: {
        type: Date,
      },
      reviewedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
      reviewedAt: {
        type: Date,
      },
      disabledReason: {
        type: String,
        trim: true,
      },
      pendingPublicShareRequest: {
        requestedBy: {
          type: Schema.Types.ObjectId,
          ref: 'User',
        },
        requestedAt: {
          type: Date,
        },
        accessRoleId: {
          type: String,
          trim: true,
        },
      },
    },
    visibility: {
      type: String,
      enum: ['private', 'shared_only', 'marketplace'],
      default: 'private',
      index: true,
    },
    governanceEvents: {
      type: [
        {
          type: {
            type: String,
            enum: [
              'submitted_for_review',
              'published',
              'archived',
              'disabled',
              're_enabled',
              'official_added',
              'official_removed',
              'public_share_requested',
              'public_share_request_cleared',
              'ownership_transferred',
              'visibility_changed',
              'soft_deleted',
            ],
            required: true,
          },
          actor: {
            type: Schema.Types.ObjectId,
            ref: 'User',
            required: true,
          },
          occurredAt: {
            type: Date,
            required: true,
          },
          metadata: {
            type: Schema.Types.Mixed,
            default: undefined,
          },
        },
      ],
      default: [],
    },
    deletion: {
      deletedAt: {
        type: Date,
        index: true,
      },
      deletedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
      previousStatus: {
        type: String,
        enum: ['draft', 'in_review', 'published', 'archived', 'disabled', 'deleted'],
      },
      previousVisibility: {
        type: String,
        enum: ['private', 'shared_only', 'marketplace'],
      },
      aclSnapshot: {
        type: [Schema.Types.Mixed],
        default: undefined,
      },
      projectIds: {
        type: [Schema.Types.ObjectId],
        default: undefined,
      },
    },
    /** MCP server names extracted from tools for efficient querying */
    mcpServerNames: {
      type: [String],
      default: [],
      index: true,
    },
    /** Per-tool configuration (defer_loading, allowed_callers) */
    tool_options: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    /** Subagent spawning configuration — isolated-context child agents. */
    subagents: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

agentSchema.index({ id: 1, tenantId: 1 }, { unique: true });
agentSchema.index({ updatedAt: -1, _id: 1 });
agentSchema.index({ 'edges.to': 1 });
agentSchema.index({ 'governance.status': 1, visibility: 1, 'governance.isOfficial': 1 });
agentSchema.index({ 'governance.status': 1, 'deletion.deletedAt': 1 });

export default agentSchema;
