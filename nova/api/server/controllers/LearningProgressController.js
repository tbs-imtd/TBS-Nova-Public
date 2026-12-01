const { logger } = require('@librechat/data-schemas');
const LearningProgress = require('~/models/LearningProgress');
const LearningProgressMutation = require('~/models/LearningProgressMutation');
const LearningEvent = require('~/models/LearningEvent');
const {
  sanitizeIdentifier,
  sanitizeBoundedString,
  getTenantContext,
} = require('~/server/controllers/LearningController');
const {
  getLearningContentManifest,
  getModuleAudience,
  getPathAudience,
  getLabAudience,
  getKnowledgeCheckAudience,
} = require('~/server/services/learningContentManifest');
const { computeLearningAchievements } = require('~/server/services/learningAchievements');

const ALLOWED_CONFIDENCES = new Set(['beginner', 'intermediate', 'pro']);
const ALLOWED_ROLES = new Set([
  'all-employees',
  'analyst',
  'manager-executive',
  'communications',
  'finance-procurement',
  'human-resources',
  'program-delivery',
  'digital-it',
  'champion',
  'administrator',
]);
const ALLOWED_VISIT_KINDS = new Set([
  'home',
  'path',
  'module',
  'lab',
  'explore',
  'support',
  'updates',
]);
const OPERATION_TYPES = new Set([
  'path_started',
  'lab_started',
  'checklist_item_set',
  'lab_step_set',
  'knowledge_check_submitted',
  'preferences_set',
  'last_visit_set',
]);

const ID_LIST_LIMIT = 200;
const ENTRY_MAP_LIMIT = 300;
const ITEMS_PER_ENTRY_LIMIT = 100;
const ACTIVITY_WEEKS_LIMIT = 104;
const APPLIED_MUTATIONS_LIMIT = 200;
const APPLIED_RESET_MUTATIONS_LIMIT = 200;
const OPERATIONS_LIMIT = 100;
const LEGACY_ITEM_MAX_LENGTH = 300;
const SAVE_ATTEMPTS = 3;
const RESUME_GAP_MS = 7 * 24 * 60 * 60 * 1000;
const MUTATION_IDEMPOTENCY_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;
const MUTATION_CLOCK_SKEW_MS = 5 * 60 * 1000;
const LOCALE_PATTERN = /^[a-zA-Z0-9_-]{2,16}$/;

/** 'en-US' and 'en' must land in the same analytics bucket. */
const normalizeLocale = (value) => {
  if (typeof value !== 'string' || !LOCALE_PATTERN.test(value.trim())) {
    return null;
  }
  return value.trim().toLowerCase().split(/[-_]/, 1)[0];
};

const isPlainObject = (value) =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const hasOwn = (record, key) => Object.hasOwn(record, key);

const getISOWeekKey = (date) => {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayOfWeek = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

const entryMapToRecord = (entries) =>
  Object.fromEntries((entries ?? []).map((entry) => [entry.id, entry.items]));

const serializeCompletion = (entry) => ({
  id: entry.id,
  completedAt: entry.completedAt.toISOString(),
  contentVersion: entry.contentVersion ?? null,
  source: entry.source ?? 'legacy_import',
});

const serializeProgress = (doc) => ({
  schemaVersion: doc.schemaVersion ?? 2,
  generation: doc.generation ?? 0,
  revision: doc.revision ?? 0,
  legacyMigrationCompleted: doc.legacyMigrationCompleted ?? false,
  startedPathIds: doc.startedPathIds ?? [],
  startedLabIds: doc.startedLabIds ?? [],
  completedModules: (doc.completedModules ?? []).map(serializeCompletion),
  completedLabs: (doc.completedLabs ?? []).map(serializeCompletion),
  completedPaths: (doc.completedPaths ?? []).map(serializeCompletion),
  checklistByModule: entryMapToRecord(doc.checklistByModule),
  labStepsByLab: entryMapToRecord(doc.labStepsByLab),
  knowledgeChecks: Object.fromEntries(
    (doc.knowledgeChecks ?? []).map((entry) => [
      entry.id,
      {
        correctAnswers: entry.correctAnswers,
        totalQuestions: entry.totalQuestions,
        attempts: entry.attempts ?? 1,
        firstCorrectAttempt: entry.firstCorrectAttempt ?? null,
        completedAt: entry.completedAt.toISOString(),
        contentVersion: entry.contentVersion ?? null,
        source: entry.source ?? 'legacy_import',
      },
    ]),
  ),
  preferences:
    doc.preferences == null
      ? null
      : {
          role: doc.preferences.role ?? null,
          confidence: doc.preferences.confidence ?? null,
          goalPathId: doc.preferences.goalPathId ?? null,
        },
  lastVisit:
    doc.lastVisit == null ? null : { kind: doc.lastVisit.kind, id: doc.lastVisit.id ?? null },
  lastActivityAt: doc.lastActivityAt == null ? null : doc.lastActivityAt.toISOString(),
  activityWeeks: doc.activityWeeks ?? [],
  updatedAt: doc.updatedAt == null ? null : doc.updatedAt.toISOString(),
});

const progressResponse = (doc, now = new Date()) => ({
  progress: doc == null ? null : serializeProgress(doc),
  achievements: computeLearningAchievements(doc, now),
});

const sanitizeMutationEnvelope = (body) => {
  if (!isPlainObject(body) || !Number.isInteger(body.generation) || body.generation < 0) {
    return null;
  }
  const mutationId = sanitizeBoundedString(body.mutationId, 128);
  if (!mutationId) {
    return null;
  }
  const mutationCreatedAt = body.mutationCreatedAt;
  const now = Date.now();
  if (
    !Number.isSafeInteger(mutationCreatedAt) ||
    mutationCreatedAt < now - MUTATION_IDEMPOTENCY_HORIZON_MS ||
    mutationCreatedAt > now + MUTATION_CLOCK_SKEW_MS
  ) {
    return null;
  }
  return {
    generation: body.generation,
    mutationId,
    mutationCreatedAt,
    locale: normalizeLocale(body.locale),
  };
};

const sanitizePreferences = (value) => {
  if (!isPlainObject(value)) {
    return null;
  }
  const role = value.role == null ? null : sanitizeIdentifier(value.role);
  const confidence = value.confidence == null ? null : value.confidence;
  const goalPathId = value.goalPathId == null ? null : sanitizeIdentifier(value.goalPathId);
  if (
    (role != null && !ALLOWED_ROLES.has(role)) ||
    (confidence != null && !ALLOWED_CONFIDENCES.has(confidence))
  ) {
    return null;
  }
  return { role, confidence, goalPathId };
};

const sanitizeLastVisit = (value, manifest) => {
  if (!isPlainObject(value) || !ALLOWED_VISIT_KINDS.has(value.kind)) {
    return null;
  }
  if (value.kind === 'path' || value.kind === 'module' || value.kind === 'lab') {
    const id = sanitizeIdentifier(value.id);
    const collections = {
      path: manifest.paths,
      module: manifest.modules,
      lab: manifest.labs,
    };
    const collection = collections[value.kind];
    return id && hasOwn(collection, id) ? { kind: value.kind, id } : null;
  }
  return value.id == null ? { kind: value.kind, id: null } : null;
};

const hasAll = (completed, required) =>
  required.length > 0 && required.every((id) => completed.has(id));

const addCompletion = (entries, id, now, source, contentVersion) => {
  const trustedContentVersion = source === 'server_derived' ? contentVersion : null;
  const existing = entries.find(
    (entry) =>
      entry.id === id &&
      entry.source === source &&
      (entry.contentVersion ?? null) === trustedContentVersion,
  );
  if (existing != null) {
    return false;
  }
  entries.push({ id, completedAt: now, contentVersion: trustedContentVersion, source });
  return true;
};

const deriveCompletions = (doc, now, source) => {
  const manifest = getLearningContentManifest();
  const currentEvidence = (entry) =>
    new Set(
      entry.items.filter(
        (itemId) =>
          source === 'legacy_import' || entry.itemVersions?.get(itemId) === manifest.contentVersion,
      ),
    );
  const checklist = new Map(
    (doc.checklistByModule ?? []).map((entry) => [entry.id, currentEvidence(entry)]),
  );
  const labSteps = new Map(
    (doc.labStepsByLab ?? []).map((entry) => [entry.id, currentEvidence(entry)]),
  );
  const correctChecks = new Set(
    (doc.knowledgeChecks ?? [])
      .filter(
        (entry) =>
          entry.correctAnswers === entry.totalQuestions &&
          (source === 'legacy_import' ||
            (entry.source === 'server_derived' &&
              entry.contentVersion === manifest.contentVersion)),
      )
      .map((entry) => entry.id),
  );
  const isEligibleCompletion = (entry) =>
    source === 'legacy_import' ||
    (entry.source === 'server_derived' && entry.contentVersion === manifest.contentVersion);
  const completedModuleIds = new Set(
    (doc.completedModules ?? []).filter(isEligibleCompletion).map((entry) => entry.id),
  );
  const completedLabIds = new Set(
    (doc.completedLabs ?? []).filter(isEligibleCompletion).map((entry) => entry.id),
  );
  const transitions = { completedModuleIds: [], completedLabIds: [], completedPathIds: [] };

  for (const [moduleId, definition] of Object.entries(manifest.modules)) {
    const requirements = [...definition.checklistItemIds, ...definition.knowledgeCheckIds];
    const satisfied = new Set([
      ...(checklist.get(moduleId) ?? []),
      ...definition.knowledgeCheckIds.filter((id) => correctChecks.has(id)),
    ]);
    if (
      hasAll(satisfied, requirements) &&
      addCompletion(doc.completedModules, moduleId, now, source, manifest.contentVersion)
    ) {
      completedModuleIds.add(moduleId);
      transitions.completedModuleIds.push(moduleId);
    }
  }

  for (const [labId, definition] of Object.entries(manifest.labs)) {
    const requirements = [...definition.instructionIds, ...definition.knowledgeCheckIds];
    const satisfied = new Set([
      ...(labSteps.get(labId) ?? []),
      ...definition.knowledgeCheckIds.filter((id) => correctChecks.has(id)),
    ]);
    if (
      hasAll(satisfied, requirements) &&
      addCompletion(doc.completedLabs, labId, now, source, manifest.contentVersion)
    ) {
      completedLabIds.add(labId);
      transitions.completedLabIds.push(labId);
    }
  }

  for (const [pathId, definition] of Object.entries(manifest.paths)) {
    const requirements = [...definition.moduleIds, ...definition.labIds];
    const satisfied = new Set([...completedModuleIds, ...completedLabIds]);
    if (
      hasAll(satisfied, requirements) &&
      addCompletion(doc.completedPaths, pathId, now, source, manifest.contentVersion)
    ) {
      transitions.completedPathIds.push(pathId);
    }
  }
  return transitions;
};

const setEntryItem = (entries, entryId, itemId, completed, contentVersion = null) => {
  let entry = entries.find((candidate) => candidate.id === entryId);
  if (entry == null) {
    if (!completed || entries.length >= ENTRY_MAP_LIMIT) {
      return false;
    }
    entries.push({
      id: entryId,
      items: [itemId],
      itemVersions: contentVersion == null ? {} : { [itemId]: contentVersion },
    });
    return true;
  }
  const current = new Set(entry.items);
  const hadItem = current.has(itemId);
  if (completed === hadItem) {
    if (
      !completed ||
      contentVersion == null ||
      entry.itemVersions?.get(itemId) === contentVersion
    ) {
      return false;
    }
    entry.itemVersions ??= new Map();
    entry.itemVersions.set(itemId, contentVersion);
    return true;
  }
  if (completed) {
    if (current.size >= ITEMS_PER_ENTRY_LIMIT) {
      return false;
    }
    current.add(itemId);
    if (contentVersion != null) {
      entry.itemVersions ??= new Map();
      entry.itemVersions.set(itemId, contentVersion);
    }
  } else {
    current.delete(itemId);
    entry.itemVersions?.delete(itemId);
  }
  entry.items = [...current];
  return true;
};

const appendUnique = (values, value) => {
  if (values.includes(value) || values.length >= ID_LIST_LIMIT) {
    return false;
  }
  values.push(value);
  return true;
};

const applyKnowledgeCheck = (
  doc,
  definition,
  knowledgeCheckId,
  selectedChoiceIds,
  now,
  contentVersion,
) => {
  if (!Array.isArray(selectedChoiceIds)) {
    return null;
  }
  const selected = [];
  const seen = new Set();
  for (const rawId of selectedChoiceIds) {
    const id = sanitizeIdentifier(rawId);
    if (!id || seen.has(id) || !definition.choiceIds.includes(id)) {
      return null;
    }
    seen.add(id);
    selected.push(id);
  }
  if (selected.length === 0) {
    return null;
  }
  const correct =
    selected.length === definition.correctChoiceIds.length &&
    definition.correctChoiceIds.every((id) => seen.has(id));
  const current = doc.knowledgeChecks.find(
    (entry) =>
      entry.id === knowledgeCheckId &&
      entry.source === 'server_derived' &&
      entry.contentVersion === contentVersion,
  );
  const trustedAttempts = current?.attempts ?? 0;
  const attempt = trustedAttempts + 1;
  const wasCorrect = current != null && current.correctAnswers === current.totalQuestions;
  let firstCorrectAttempt = null;
  if (wasCorrect) {
    firstCorrectAttempt = current.firstCorrectAttempt ?? current.attempts ?? 1;
  } else if (correct) {
    firstCorrectAttempt = attempt;
  }
  const next = {
    id: knowledgeCheckId,
    correctAnswers: correct || wasCorrect ? 1 : 0,
    totalQuestions: 1,
    attempts: attempt,
    firstCorrectAttempt,
    completedAt: wasCorrect ? current.completedAt : now,
    contentVersion,
    source: 'server_derived',
  };
  if (current == null) {
    doc.knowledgeChecks.push(next);
  } else {
    Object.assign(current, next);
  }
  return { ...next, correctAnswers: correct ? 1 : 0, completedAt: now };
};

const sanitizeOperation = (value, manifest) => {
  if (!isPlainObject(value) || !OPERATION_TYPES.has(value.type)) {
    return null;
  }
  if (value.type === 'path_started') {
    const pathId = sanitizeIdentifier(value.pathId);
    return pathId && hasOwn(manifest.paths, pathId) ? { type: value.type, pathId } : null;
  }
  if (value.type === 'lab_started') {
    const labId = sanitizeIdentifier(value.labId);
    return labId && hasOwn(manifest.labs, labId) ? { type: value.type, labId } : null;
  }
  if (value.type === 'checklist_item_set') {
    const moduleId = sanitizeIdentifier(value.moduleId);
    const itemId = sanitizeIdentifier(value.itemId);
    return moduleId &&
      itemId &&
      hasOwn(manifest.modules, moduleId) &&
      manifest.modules[moduleId].checklistItemIds.includes(itemId) &&
      typeof value.completed === 'boolean'
      ? { type: value.type, moduleId, itemId, completed: value.completed }
      : null;
  }
  if (value.type === 'lab_step_set') {
    const labId = sanitizeIdentifier(value.labId);
    const stepId = sanitizeIdentifier(value.stepId);
    return labId &&
      stepId &&
      hasOwn(manifest.labs, labId) &&
      manifest.labs[labId].instructionIds.includes(stepId) &&
      typeof value.completed === 'boolean'
      ? { type: value.type, labId, stepId, completed: value.completed }
      : null;
  }
  if (value.type === 'knowledge_check_submitted') {
    const knowledgeCheckId = sanitizeIdentifier(value.knowledgeCheckId);
    if (!knowledgeCheckId || !hasOwn(manifest.knowledgeChecks, knowledgeCheckId)) {
      return null;
    }
    const moduleId = value.moduleId == null ? null : sanitizeIdentifier(value.moduleId);
    const labId = value.labId == null ? null : sanitizeIdentifier(value.labId);
    if (
      (moduleId != null && labId != null) ||
      (value.moduleId != null &&
        (!moduleId ||
          !hasOwn(manifest.modules, moduleId) ||
          !manifest.modules[moduleId].knowledgeCheckIds.includes(knowledgeCheckId))) ||
      (value.labId != null &&
        (!labId ||
          !hasOwn(manifest.labs, labId) ||
          !manifest.labs[labId].knowledgeCheckIds.includes(knowledgeCheckId)))
    ) {
      return null;
    }
    return {
      type: value.type,
      knowledgeCheckId,
      selectedChoiceIds: value.selectedChoiceIds,
      moduleId,
      labId,
    };
  }
  if (value.type === 'preferences_set') {
    const preferences = sanitizePreferences(value.preferences);
    return preferences == null ||
      (preferences.goalPathId != null && !hasOwn(manifest.paths, preferences.goalPathId))
      ? null
      : { type: value.type, preferences };
  }
  const lastVisit = sanitizeLastVisit(value.lastVisit, manifest);
  return lastVisit == null ? null : { type: value.type, lastVisit };
};

const applyOperations = (doc, operations, now) => {
  const manifest = getLearningContentManifest();
  const transitions = {
    startedPathIds: [],
    startedLabIds: [],
    completedModuleIds: [],
    completedLabIds: [],
    completedPathIds: [],
    knowledgeCheckResults: [],
    resumed: false,
  };
  let substantiveChange = false;
  let visitRecorded = false;

  for (const rawOperation of operations) {
    const operation = sanitizeOperation(rawOperation, manifest);
    if (operation == null) {
      return null;
    }
    if (operation.type === 'path_started') {
      doc.lastVisit = { kind: 'path', id: operation.pathId };
      if (appendUnique(doc.startedPathIds, operation.pathId)) {
        transitions.startedPathIds.push(operation.pathId);
        substantiveChange = true;
      }
    } else if (operation.type === 'lab_started') {
      doc.lastVisit = { kind: 'lab', id: operation.labId };
      if (appendUnique(doc.startedLabIds, operation.labId)) {
        transitions.startedLabIds.push(operation.labId);
        substantiveChange = true;
      }
    } else if (operation.type === 'checklist_item_set') {
      substantiveChange =
        setEntryItem(
          doc.checklistByModule,
          operation.moduleId,
          operation.itemId,
          operation.completed,
          manifest.contentVersion,
        ) || substantiveChange;
    } else if (operation.type === 'lab_step_set') {
      substantiveChange =
        setEntryItem(
          doc.labStepsByLab,
          operation.labId,
          operation.stepId,
          operation.completed,
          manifest.contentVersion,
        ) || substantiveChange;
    } else if (operation.type === 'knowledge_check_submitted') {
      const result = applyKnowledgeCheck(
        doc,
        manifest.knowledgeChecks[operation.knowledgeCheckId],
        operation.knowledgeCheckId,
        operation.selectedChoiceIds,
        now,
        manifest.contentVersion,
      );
      if (result == null) {
        return null;
      }
      transitions.knowledgeCheckResults.push({
        ...result,
        moduleId: operation.moduleId,
        labId: operation.labId,
      });
      substantiveChange = true;
    } else if (operation.type === 'preferences_set') {
      doc.preferences = operation.preferences;
    } else {
      doc.lastVisit = operation.lastVisit;
      visitRecorded = true;
    }
  }

  const completions = deriveCompletions(doc, now, 'server_derived');
  transitions.completedModuleIds = completions.completedModuleIds;
  transitions.completedLabIds = completions.completedLabIds;
  transitions.completedPathIds = completions.completedPathIds;
  substantiveChange =
    substantiveChange ||
    completions.completedModuleIds.length > 0 ||
    completions.completedLabIds.length > 0 ||
    completions.completedPathIds.length > 0;

  const previousActivityAt = doc.lastActivityAt;
  transitions.resumed =
    (substantiveChange || visitRecorded) &&
    previousActivityAt != null &&
    now.getTime() - previousActivityAt.getTime() > RESUME_GAP_MS;
  if (substantiveChange || visitRecorded || transitions.resumed) {
    doc.lastActivityAt = now;
    const weekKey = getISOWeekKey(now);
    if (!doc.activityWeeks.includes(weekKey)) {
      doc.activityWeeks = [...doc.activityWeeks, weekKey].slice(-ACTIVITY_WEEKS_LIMIT);
    }
  }
  return transitions;
};

const buildTransitionEvents = ({ userId, tenantId, locale, transitions, reset }) => {
  const base = { user: userId, tenantId, source: 'learning_hub', locale };
  if (reset) {
    return [{ ...base, eventName: 'progress_reset' }];
  }
  const events = [];
  if (transitions.resumed) {
    events.push({ ...base, eventName: 'progress_resumed' });
  }
  for (const pathId of transitions.startedPathIds) {
    events.push({ ...base, eventName: 'path_started', pathId, audience: getPathAudience(pathId) });
  }
  for (const labId of transitions.startedLabIds) {
    events.push({ ...base, eventName: 'lab_started', labId, audience: getLabAudience(labId) });
  }
  for (const moduleId of transitions.completedModuleIds) {
    events.push({
      ...base,
      eventName: 'module_completed',
      moduleId,
      audience: getModuleAudience(moduleId),
    });
  }
  for (const labId of transitions.completedLabIds) {
    events.push({ ...base, eventName: 'lab_completed', labId, audience: getLabAudience(labId) });
  }
  for (const pathId of transitions.completedPathIds) {
    events.push({
      ...base,
      eventName: 'path_completed',
      pathId,
      audience: getPathAudience(pathId),
    });
  }
  for (const check of transitions.knowledgeCheckResults) {
    events.push({
      ...base,
      eventName: 'knowledge_check_result',
      knowledgeCheckId: check.id,
      moduleId: check.moduleId,
      labId: check.labId,
      audience: getKnowledgeCheckAudience(check.id),
      result: check.correctAnswers === check.totalQuestions ? 'correct' : 'incorrect',
      metadata: { attempt: Math.min(check.attempts, 100) },
    });
  }
  return events;
};

/** Learner progress is authoritative; analytics remain best-effort so a reporting outage
 * cannot reject or roll back a valid learning action. Durable delivery needs a separate outbox. */
const recordEvents = async (events, caller) => {
  if (events.length === 0) {
    return;
  }
  try {
    await LearningEvent.insertMany(events, { ordered: false });
  } catch (error) {
    logger.error(`[LearningProgressController.${caller}] Error recording learning events:`, error);
  }
};

const getOrCreateProgress = async (userId) => {
  const existing = await LearningProgress.findOne({ user: userId });
  return existing ?? new LearningProgress({ user: userId });
};

const archiveMutationIds = async ({ userId, tenantId, mutationIds }) => {
  if (mutationIds.length === 0) {
    return;
  }
  const expiresAt = new Date(Date.now() + MUTATION_IDEMPOTENCY_HORIZON_MS);
  await LearningProgressMutation.bulkWrite(
    mutationIds.map((mutationId) => ({
      updateOne: {
        filter: { user: userId, mutationId },
        update: { $setOnInsert: { user: userId, mutationId, tenantId, expiresAt } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
};

const validateRequestContext = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ message: 'Unauthorized' });
    return null;
  }
  const envelope = sanitizeMutationEnvelope(req.body);
  if (envelope == null) {
    res.status(400).json({ message: 'Invalid learning progress mutation' });
    return null;
  }
  const tenantContext = getTenantContext(req);
  if (!tenantContext.isValid) {
    res.status(400).json({ message: 'Invalid tenant context' });
    return null;
  }
  return { userId, envelope, tenantId: tenantContext.tenantId };
};

const saveMutation = async ({
  userId,
  envelope,
  tenantId,
  mutate,
  retainResetMutation = false,
}) => {
  let lastError;
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    try {
      const doc = await getOrCreateProgress(userId);
      const generation = doc.generation ?? 0;
      if (
        (doc.appliedMutationIds ?? []).includes(envelope.mutationId) ||
        (doc.appliedResetMutationIds ?? []).includes(envelope.mutationId) ||
        (await LearningProgressMutation.exists({ user: userId, mutationId: envelope.mutationId }))
      ) {
        return { duplicate: true, doc, transitions: null };
      }
      if (generation !== envelope.generation) {
        return { conflict: true, doc };
      }
      doc.schemaVersion = 2;
      doc.tenantId = tenantId;
      const transitions = mutate(doc);
      if (transitions == null) {
        return { invalid: true };
      }
      doc.revision = (doc.revision ?? 0) + 1;
      const nextMutationIds = [...(doc.appliedMutationIds ?? []), envelope.mutationId];
      const archiveCount = Math.max(0, nextMutationIds.length - APPLIED_MUTATIONS_LIMIT);
      await archiveMutationIds({
        userId,
        tenantId,
        mutationIds: nextMutationIds.slice(0, archiveCount),
      });
      /** The active window is saved atomically with progress. Older applied tokens are archived
       * before eviction, so a crash cannot create a deduplication gap. */
      doc.appliedMutationIds = nextMutationIds.slice(archiveCount);
      if (retainResetMutation) {
        doc.appliedResetMutationIds = [
          ...(doc.appliedResetMutationIds ?? []),
          envelope.mutationId,
        ].slice(-APPLIED_RESET_MUTATIONS_LIMIT);
      }
      await doc.save();
      return { doc, transitions };
    } catch (error) {
      lastError = error;
      if (error?.name !== 'VersionError' && error?.code !== 11000) {
        throw error;
      }
    }
  }
  throw lastError;
};

const getLearningProgress = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const doc = await LearningProgress.findOne({ user: userId }).lean();
    return res.status(200).json(progressResponse(doc));
  } catch (error) {
    logger.error('[LearningProgressController.getLearningProgress] Error:', error);
    return res.status(500).json({ message: 'Error fetching learning progress' });
  }
};

const applyLearningProgressOperations = async (req, res) => {
  try {
    const context = validateRequestContext(req, res);
    if (context == null) {
      return;
    }
    if (
      !Array.isArray(req.body.operations) ||
      req.body.operations.length === 0 ||
      req.body.operations.length > OPERATIONS_LIMIT
    ) {
      return res.status(400).json({ message: 'Invalid learning progress operations' });
    }
    const now = new Date();
    const result = await saveMutation({
      ...context,
      mutate: (doc) => applyOperations(doc, req.body.operations, now),
    });
    if (result.invalid) {
      return res.status(400).json({ message: 'Invalid learning progress operation' });
    }
    if (result.conflict) {
      return res.status(409).json({
        message: 'Learning progress generation conflict',
        ...progressResponse(result.doc, now),
      });
    }
    if (!result.duplicate && req.body.telemetryRecorded !== true) {
      await recordEvents(
        buildTransitionEvents({
          userId: context.userId,
          tenantId: context.tenantId,
          locale: context.envelope.locale,
          transitions: result.transitions,
          reset: false,
        }),
        'applyLearningProgressOperations',
      );
    }
    return res.status(200).json(progressResponse(result.doc, now));
  } catch (error) {
    logger.error('[LearningProgressController.applyLearningProgressOperations] Error:', error);
    return res.status(500).json({ message: 'Error applying learning progress operations' });
  }
};

const clearProgress = (doc) => {
  doc.schemaVersion = 2;
  doc.generation = (doc.generation ?? 0) + 1;
  doc.appliedMutationIds = [];
  doc.startedPathIds = [];
  doc.startedLabIds = [];
  doc.completedModules = [];
  doc.completedLabs = [];
  doc.completedPaths = [];
  doc.checklistByModule = [];
  doc.labStepsByLab = [];
  doc.knowledgeChecks = [];
  doc.preferences = null;
  doc.lastVisit = null;
  doc.lastActivityAt = null;
  doc.activityWeeks = [];
  doc.legacyMigrationCompleted = true;
  return { reset: true };
};

const resetLearningProgress = async (req, res) => {
  try {
    const context = validateRequestContext(req, res);
    if (context == null) {
      return;
    }
    const now = new Date();
    const result = await saveMutation({
      ...context,
      mutate: clearProgress,
      retainResetMutation: true,
    });
    if (result.conflict) {
      return res.status(409).json({
        message: 'Learning progress generation conflict',
        ...progressResponse(result.doc, now),
      });
    }
    if (!result.duplicate && req.body.telemetryRecorded !== true) {
      await recordEvents(
        buildTransitionEvents({
          userId: context.userId,
          tenantId: context.tenantId,
          locale: context.envelope.locale,
          transitions: null,
          reset: true,
        }),
        'resetLearningProgress',
      );
    }
    return res.status(200).json(progressResponse(result.doc, now));
  } catch (error) {
    logger.error('[LearningProgressController.resetLearningProgress] Error:', error);
    return res.status(500).json({ message: 'Error resetting learning progress' });
  }
};

const sanitizeKnownIdList = (value, collection) => {
  if (!Array.isArray(value)) {
    return [];
  }
  const result = [];
  for (const rawId of value) {
    const id = sanitizeIdentifier(rawId);
    if (id && hasOwn(collection, id) && !result.includes(id) && result.length < ID_LIST_LIMIT) {
      result.push(id);
    }
  }
  return result;
};

const normalizeLegacyEntryItems = (rawItems, allowedItems, aliases) => {
  if (!Array.isArray(rawItems)) {
    return null;
  }
  const items = [];
  for (const rawItem of rawItems) {
    const item = sanitizeBoundedString(rawItem, LEGACY_ITEM_MAX_LENGTH);
    let itemId = null;
    if (item && allowedItems.includes(item)) {
      itemId = item;
    } else if (item && hasOwn(aliases, item)) {
      itemId = aliases[item];
    }
    if (itemId && !items.includes(itemId) && items.length < ITEMS_PER_ENTRY_LIMIT) {
      items.push(itemId);
    }
  }
  return items;
};

const forEachLegacyEntry = (value, definitions, property, aliasProperty, visit) => {
  if (!isPlainObject(value)) {
    return;
  }
  for (const [rawEntryId, rawItems] of Object.entries(value)) {
    const entryId = sanitizeIdentifier(rawEntryId);
    const definition = entryId && hasOwn(definitions, entryId) ? definitions[entryId] : null;
    const allowedItems = definition?.[property];
    if (!entryId || !allowedItems) {
      continue;
    }
    const items = normalizeLegacyEntryItems(
      rawItems,
      allowedItems,
      definition?.[aliasProperty] ?? {},
    );
    if (items != null) {
      visit(entryId, items);
    }
  }
};

const importEntryMap = (entries, value, definitions, property, aliasProperty) => {
  forEachLegacyEntry(value, definitions, property, aliasProperty, (entryId, items) => {
    for (const itemId of items) {
      setEntryItem(entries, entryId, itemId, true);
    }
  });
};

const replaceEntryMap = (entries, value, definitions, property, aliasProperty) => {
  forEachLegacyEntry(value, definitions, property, aliasProperty, (entryId, items) => {
    const entry = entries.find((candidate) => candidate.id === entryId);
    if (entry != null) {
      entry.items = items;
    } else if (items.length > 0 && entries.length < ENTRY_MAP_LIMIT) {
      entries.push({ id: entryId, items });
    }
  });
};

const applyLegacyMigration = (doc, body, now) => {
  if (doc.legacyMigrationCompleted) {
    return { migrated: false, transitions: null };
  }
  const manifest = getLearningContentManifest();
  for (const pathId of sanitizeKnownIdList(body.startedPathIds, manifest.paths)) {
    appendUnique(doc.startedPathIds, pathId);
  }
  for (const labId of sanitizeKnownIdList(body.startedLabIds, manifest.labs)) {
    appendUnique(doc.startedLabIds, labId);
  }
  importEntryMap(
    doc.checklistByModule,
    body.checklistByModule,
    manifest.modules,
    'checklistItemIds',
    'checklistAliases',
  );
  importEntryMap(
    doc.labStepsByLab,
    body.labStepsByLab,
    manifest.labs,
    'instructionIds',
    'instructionAliases',
  );
  const preferences = sanitizePreferences(body.preferences);
  if (
    preferences != null &&
    (preferences.goalPathId == null || hasOwn(manifest.paths, preferences.goalPathId))
  ) {
    doc.preferences = preferences;
  }
  const lastVisit = sanitizeLastVisit(body.lastVisit, manifest);
  if (lastVisit != null) {
    doc.lastVisit = lastVisit;
  }
  doc.legacyMigrationCompleted = true;
  const completions = deriveCompletions(doc, now, 'legacy_import');
  return {
    migrated: true,
    transitions: {
      resumed: false,
      startedPathIds: [],
      startedLabIds: [],
      ...completions,
      knowledgeCheckResults: [],
    },
  };
};

const migrateLearningProgressV1 = async (req, res) => {
  try {
    const context = validateRequestContext(req, res);
    if (context == null) {
      return;
    }
    const now = new Date();
    const result = await saveMutation({
      ...context,
      mutate: (doc) => applyLegacyMigration(doc, req.body, now),
    });
    if (result.conflict) {
      return res.status(409).json({
        message: 'Learning progress generation conflict',
        ...progressResponse(result.doc, now),
      });
    }
    return res.status(200).json(progressResponse(result.doc, now));
  } catch (error) {
    logger.error('[LearningProgressController.migrateLearningProgressV1] Error:', error);
    return res.status(500).json({ message: 'Error migrating learning progress' });
  }
};

const applyLegacySnapshot = (doc, body, now) => {
  const manifest = getLearningContentManifest();
  for (const pathId of sanitizeKnownIdList(body.startedPathIds, manifest.paths)) {
    appendUnique(doc.startedPathIds, pathId);
  }
  for (const labId of sanitizeKnownIdList(body.startedLabIds, manifest.labs)) {
    appendUnique(doc.startedLabIds, labId);
  }
  replaceEntryMap(
    doc.checklistByModule,
    body.checklistByModule,
    manifest.modules,
    'checklistItemIds',
    'checklistAliases',
  );
  replaceEntryMap(
    doc.labStepsByLab,
    body.labStepsByLab,
    manifest.labs,
    'instructionIds',
    'instructionAliases',
  );
  const preferences = sanitizePreferences(body.preferences);
  if (
    preferences != null &&
    (preferences.goalPathId == null || hasOwn(manifest.paths, preferences.goalPathId))
  ) {
    doc.preferences = preferences;
  }
  const lastVisit = sanitizeLastVisit(body.lastVisit, manifest);
  if (lastVisit != null) {
    doc.lastVisit = lastVisit;
  }
  deriveCompletions(doc, now, 'legacy_import');
};

/** Temporary safe-subset bridge for clients loaded before the v2 protocol deploys. */
const syncLegacyLearningProgress = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ message: 'Invalid legacy learning progress payload' });
    }
    const tenantContext = getTenantContext(req);
    if (!tenantContext.isValid) {
      return res.status(400).json({ message: 'Invalid tenant context' });
    }

    const now = new Date();
    let lastError;
    for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
      try {
        const doc = await getOrCreateProgress(userId);
        if ((doc.generation ?? 0) > 0 || (doc.appliedMutationIds ?? []).length > 0) {
          return res.status(409).json({
            message: 'Refresh required after learning progress changed',
            ...progressResponse(doc, now),
          });
        }
        doc.schemaVersion = 2;
        doc.tenantId = tenantContext.tenantId;
        const reset = req.body.reset === true;
        if (reset) {
          clearProgress(doc);
        } else {
          applyLegacySnapshot(doc, req.body, now);
        }
        doc.revision = (doc.revision ?? 0) + 1;
        await doc.save();
        if (reset) {
          await recordEvents(
            buildTransitionEvents({
              userId,
              tenantId: tenantContext.tenantId,
              locale: normalizeLocale(req.body.locale),
              transitions: null,
              reset: true,
            }),
            'syncLegacyLearningProgress',
          );
        }
        return res.status(200).json(progressResponse(doc, now));
      } catch (error) {
        lastError = error;
        if (error?.name !== 'VersionError' && error?.code !== 11000) {
          throw error;
        }
      }
    }
    throw lastError;
  } catch (error) {
    logger.error('[LearningProgressController.syncLegacyLearningProgress] Error:', error);
    return res.status(500).json({ message: 'Error syncing legacy learning progress' });
  }
};

module.exports = {
  getLearningProgress,
  applyLearningProgressOperations,
  resetLearningProgress,
  migrateLearningProgressV1,
  syncLegacyLearningProgress,
  getISOWeekKey,
};
