const mongoose = require('mongoose');

const { Schema } = mongoose;

const WebSearchConfigSchema = new Schema(
  {
    enabled: {
      type: Boolean,
      required: true,
      default: false,
    },
    searchProvider: {
      type: String,
      enum: ['azure_web_search', 'serper', 'searxng'],
      required: true,
      default: 'azure_web_search',
    },
    defaultMode: {
      type: String,
      enum: ['lite', 'default', 'advanced'],
      required: true,
      default: 'default',
    },
    sourceProfile: {
      type: String,
      enum: ['broad', 'canada_first'],
      required: true,
      default: 'canada_first',
    },
    allowedDomains: {
      type: [String],
      default: [],
    },
    blockedDomains: {
      type: [String],
      default: [],
    },
    providerFallbackEnabled: {
      type: Boolean,
      required: true,
      default: false,
    },
    searxngSnippetOnly: {
      type: Boolean,
      required: true,
      default: true,
    },
    safeSearch: {
      type: Number,
      enum: [0, 1, 2],
      required: true,
      default: 1,
    },
    searchTimeoutMs: {
      type: Number,
      required: true,
      min: 1000,
      max: 60000,
      default: 7500,
    },
    maxResults: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
      default: 5,
    },
  },
  {
    _id: false,
  },
);

const DeepResearchConfigSchema = new Schema(
  {
    enabled: {
      type: Boolean,
      required: true,
      default: false,
    },
    defaultSearchProvider: {
      type: String,
      enum: ['nova_searxng', 'azure_deep_research', 'azure_web_search'],
      required: true,
      default: 'azure_deep_research',
    },
    defaultMode: {
      type: String,
      enum: ['lite', 'default', 'full'],
      required: true,
      default: 'full',
    },
    defaultReportDepth: {
      type: String,
      enum: ['brief', 'standard', 'deep'],
      required: true,
      default: 'deep',
    },
    sourceProfile: {
      type: String,
      enum: ['broad', 'canada_first'],
      required: true,
      default: 'canada_first',
    },
    allowedDomains: {
      type: [String],
      default: [],
    },
    blockedDomains: {
      type: [String],
      default: [],
    },
    qualityPreset: {
      type: String,
      enum: ['conservative', 'balanced', 'comprehensive'],
      required: true,
      default: 'balanced',
    },
    maxSearchQueries: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
      default: 8,
    },
    searchResultsPerQuery: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
      default: 10,
    },
    maxCandidateSources: {
      type: Number,
      required: true,
      min: 1,
      max: 200,
      default: 50,
    },
    maxFinalSources: {
      type: Number,
      required: true,
      min: 1,
      max: 100,
      default: 20,
    },
    requestTimeoutMs: {
      type: Number,
      required: true,
      min: 60000,
      max: 1800000,
      default: 900000,
    },
  },
  {
    _id: false,
  },
);

const ProtectedBResearchConfigSchema = new Schema(
  {
    enabled: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    _id: false,
  },
);

const CodeInterpreterConfigSchema = new Schema(
  {
    enabled: {
      type: Boolean,
      required: true,
      default: false,
    },
    provider: {
      type: String,
      enum: ['local_code_api'],
      required: true,
      default: 'local_code_api',
    },
    localFallbackEnabled: {
      type: Boolean,
      required: true,
      default: false,
    },
    maxRuntimeMs: {
      type: Number,
      required: true,
      min: 30000,
      max: 1800000,
      default: 900000,
    },
    maxToolCalls: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
      default: 12,
    },
  },
  {
    _id: false,
  },
);

const AICapabilitiesConfigSchema = new Schema(
  {
    singletonKey: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    webSearch: {
      type: WebSearchConfigSchema,
      default: () => ({}),
    },
    deepResearch: {
      type: DeepResearchConfigSchema,
      default: () => ({}),
    },
    protectedBResearch: {
      type: ProtectedBResearchConfigSchema,
      default: () => ({}),
    },
    codeInterpreter: {
      type: CodeInterpreterConfigSchema,
      default: () => ({}),
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
  },
  {
    timestamps: true,
  },
);

module.exports =
  mongoose.models.AICapabilitiesConfig ||
  mongoose.model('AICapabilitiesConfig', AICapabilitiesConfigSchema);
