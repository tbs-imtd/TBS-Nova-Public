const accessPermissions = require('./accessPermissions');
const assistants = require('./assistants');
const categories = require('./categories');
const endpoints = require('./endpoints');
const staticRoute = require('./static');
const messages = require('./messages');
const learning = require('./learning');
const memories = require('./memories');
const presets = require('./presets');
const prompts = require('./prompts');
const skills = require('./skills');
const balance = require('./balance');
const actions = require('./actions');
const apiKeys = require('./apiKeys');
const banner = require('./banner');
const notifications = require('./notifications');
const search = require('./search');
const models = require('./models');
const convos = require('./convos');
const config = require('./config');
const release = require('./release');
const research = require('./research');
const agents = require('./agents');
const roles = require('./roles');
const oauth = require('./oauth');
const files = require('./files');
const share = require('./share');
const tags = require('./tags');
const auth = require('./auth');
const keys = require('./keys');
const user = require('./user');
const mcp = require('./mcp');
const knowledgeBaseDefinitions = require('./knowledgeBaseDefinitions');
const modelMetadata = require('./modelMetadata');
const adminModelPolicy = require('./admin/modelPolicy');
const adminFinOpsPolicy = require('./admin/finOpsPolicy');
const commandCenter = require('./commandCenter');
const adminUsageLimitAdjustments = require('./admin/usageLimitAdjustments');
const adminConnections = require('./admin/connections');

module.exports = {
  mcp,
  auth,
  keys,
  apiKeys,
  user,
  tags,
  roles,
  oauth,
  files,
  share,
  knowledgeBaseDefinitions,
  modelMetadata,
  adminModelPolicy,
  adminFinOpsPolicy,
  adminUsageLimitAdjustments,
  adminConnections,
  banner,
  notifications,
  agents,
  convos,
  search,
  config,
  release,
  research,
  models,
  prompts,
  skills,
  actions,
  presets,
  balance,
  messages,
  learning,
  memories,
  endpoints,
  assistants,
  categories,
  staticRoute,
  accessPermissions,
  commandCenter,
};
