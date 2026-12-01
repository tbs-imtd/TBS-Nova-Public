const accessPermissions = require('./accessPermissions');
const admin = require('./admin');
const assistants = require('./assistants');
const categories = require('./categories');
const adminAuth = require('./admin/auth');
const adminConfig = require('./admin/config');
const adminGrants = require('./admin/grants');
const adminGroups = require('./admin/groups');
const adminRoles = require('./admin/roles');
const adminUsers = require('./admin/users');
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

module.exports = {
  mcp,
  admin,
  auth,
  adminAuth,
  adminConfig,
  adminGrants,
  adminGroups,
  adminRoles,
  adminUsers,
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
  banner,
  notifications,
  agents,
  convos,
  search,
  config,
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
};
