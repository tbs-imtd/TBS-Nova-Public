import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import type {
  TLearningCompletion,
  TLearningProgress,
  TLearningProgressOperation,
  TLearningProgressResponse,
  TMigrateLearningProgressV1Request,
} from 'librechat-data-provider';
import type { LearningAudience, LearningPathId, LearningRole } from '~/content/learning';
import {
  useApplyLearningProgressOperationsMutation,
  useGetStartupConfig,
  useLearningProgressQuery,
  useMigrateLearningProgressV1Mutation,
  useResetLearningProgressMutation,
} from '~/data-provider';
import { ACADEMY_CONTENT_VERSION } from '~/content/learning/academy.shared';
import { useAuthContext } from '~/hooks';
import store from '~/store';
import { getLearningProgressStorageKey } from '~/utils/learningProgressStorage';

export { getLearningProgressStorageKey } from '~/utils/learningProgressStorage';

const SYNC_DEBOUNCE_MS = 500;
const OPERATION_BATCH_LIMIT = 100;
const RECONCILIATION_RETRY_BASE_MS = 1_000;
const RECONCILIATION_RETRY_MAX_MS = 30_000;
const MUTATION_REISSUE_AFTER_MS = 6 * 24 * 60 * 60 * 1000;

export const getLearningProgressReconciliationRetryDelay = (attempt: number): number =>
  Math.min(RECONCILIATION_RETRY_BASE_MS * 2 ** Math.max(0, attempt), RECONCILIATION_RETRY_MAX_MS);

export const getLearningProgressOperationRetryDelay = getLearningProgressReconciliationRetryDelay;

export const chunkLearningProgressOperations = (
  operations: readonly TLearningProgressOperation[],
): TLearningProgressOperation[][] => {
  const chunks: TLearningProgressOperation[][] = [];
  for (let index = 0; index < operations.length; index += OPERATION_BATCH_LIMIT) {
    chunks.push(operations.slice(index, index + OPERATION_BATCH_LIMIT));
  }
  return chunks;
};

export type LearningVisit = {
  kind: 'home' | 'path' | 'module' | 'lab' | 'explore' | 'support' | 'updates';
  id?: string;
};

export type KnowledgeCheckProgress = {
  correctAnswers: number;
  totalQuestions: number;
  completedAt: string;
};

export type LearningProgress = {
  version: 1;
  startedPathIds: string[];
  startedLabIds: string[];
  completedPathIds: string[];
  completedModuleIds: string[];
  completedLabIds: string[];
  checklistByModule: Record<string, string[]>;
  labStepsByLab: Record<string, string[]>;
  knowledgeChecks: Record<string, KnowledgeCheckProgress>;
  preferences?: {
    role?: LearningRole;
    confidence?: LearningAudience;
    goalPathId?: LearningPathId;
  };
  lastVisit?: LearningVisit;
  updatedAt?: string;
};

type ProgressUpdater = (current: LearningProgress) => LearningProgress;
type OperationFactory = (current: LearningProgress) => TLearningProgressOperation;
type SyncTask = () => Promise<void>;
type PendingOperationBatch = {
  mutationId: string;
  mutationCreatedAt: number;
  telemetryRecorded: boolean;
  attempted: boolean;
  operations: TLearningProgressOperation[];
};
type PendingReset = {
  mutationId: string;
  mutationCreatedAt: number;
  telemetryRecorded: boolean;
  attempted: boolean;
  generation: number | null;
};

export const removeLearningProgressBatch = (
  batches: PendingOperationBatch[],
  mutationId: string,
): boolean => {
  const index = batches.findIndex((batch) => batch.mutationId === mutationId);
  if (index < 0) {
    return false;
  }
  batches.splice(index, 1);
  return true;
};

export const appendLearningProgressOperation = (
  batches: PendingOperationBatch[],
  operation: TLearningProgressOperation,
  activeMutationId: string | null,
  mutationId: string,
  mutationCreatedAt: number,
  telemetryRecorded: boolean,
): void => {
  const tail = batches.at(-1);
  if (
    tail != null &&
    !tail.attempted &&
    tail.mutationId !== activeMutationId &&
    tail.telemetryRecorded === telemetryRecorded &&
    tail.operations.length < OPERATION_BATCH_LIMIT
  ) {
    tail.operations.push(operation);
    return;
  }
  batches.push({
    mutationId,
    mutationCreatedAt,
    telemetryRecorded,
    attempted: false,
    operations: [operation],
  });
};

const EMPTY_PROGRESS: LearningProgress = {
  version: 1,
  startedPathIds: [],
  startedLabIds: [],
  completedPathIds: [],
  completedModuleIds: [],
  completedLabIds: [],
  checklistByModule: {},
  labStepsByLab: {},
  knowledgeChecks: {},
};

const unique = (values: string[]) => Array.from(new Set(values));
const isCurrentServerCompletion = (entry: TLearningCompletion): boolean =>
  entry.source === 'server_derived' && entry.contentVersion === ACADEMY_CONTENT_VERSION;
type LearningMutationCrypto = {
  randomUUID?: () => string;
  getRandomValues: (values: Uint8Array) => Uint8Array;
};

export const createMutationId = (source: LearningMutationCrypto = crypto): string => {
  if (typeof source.randomUUID === 'function') {
    return source.randomUUID();
  }
  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
};

export const refreshLearningProgressMutation = <
  T extends { mutationId: string; mutationCreatedAt: number; attempted: boolean },
>(
  mutation: T,
  now = Date.now(),
  createId: () => string = createMutationId,
): T =>
  mutation.attempted || now - mutation.mutationCreatedAt < MUTATION_REISSUE_AFTER_MS
    ? mutation
    : { ...mutation, mutationId: createId(), mutationCreatedAt: now };

export const canBisectLearningProgressBatch = (
  batch: PendingOperationBatch,
  now = Date.now(),
): boolean =>
  batch.operations.length > 1 &&
  (!batch.attempted || now - batch.mutationCreatedAt < MUTATION_REISSUE_AFTER_MS);
const getOperationStorageKey = (storageKey: string) => `${storageKey}:operations-v2`;
const getResetStorageKey = (storageKey: string) => `${storageKey}:reset-v2`;

export const parsePendingLearningProgressReset = (raw: string | null): PendingReset | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isPersistedObject(parsed) ||
      typeof parsed.mutationId !== 'string' ||
      parsed.mutationId.length === 0 ||
      parsed.mutationId.length > 128 ||
      typeof parsed.mutationCreatedAt !== 'number' ||
      !Number.isSafeInteger(parsed.mutationCreatedAt) ||
      (parsed.telemetryRecorded !== undefined && typeof parsed.telemetryRecorded !== 'boolean') ||
      (parsed.attempted !== undefined && typeof parsed.attempted !== 'boolean') ||
      (parsed.generation !== null &&
        (typeof parsed.generation !== 'number' ||
          !Number.isInteger(parsed.generation) ||
          parsed.generation < 0))
    ) {
      return null;
    }
    return {
      mutationId: parsed.mutationId,
      mutationCreatedAt: parsed.mutationCreatedAt,
      telemetryRecorded: parsed.telemetryRecorded ?? false,
      attempted: parsed.attempted ?? true,
      generation: parsed.generation,
    };
  } catch {
    return null;
  }
};

const LEARNING_ROLES = new Set<LearningRole>([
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
const LEARNING_AUDIENCES = new Set<LearningAudience>(['beginner', 'intermediate', 'pro']);
const LEARNING_PATH_IDS = new Set<LearningPathId>([
  'first-15-minutes',
  'everyday-nova',
  'research-and-evidence',
  'create-and-analyze',
  'agents-and-workflows',
  'responsible-public-service-ai',
  'role-based-playbooks',
  'champion-and-administrator',
]);
const LEARNING_VISIT_KINDS = new Set<LearningVisit['kind']>([
  'home',
  'path',
  'module',
  'lab',
  'explore',
  'support',
  'updates',
]);
const OPERATION_TYPES = new Set<TLearningProgressOperation['type']>([
  'path_started',
  'lab_started',
  'checklist_item_set',
  'lab_step_set',
  'knowledge_check_submitted',
  'preferences_set',
  'last_visit_set',
]);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const isPersistedObject = (value: unknown): value is { [key: string]: unknown } =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const normalizeStringArrayRecord = (value: unknown): Record<string, string[]> => {
  if (!isPersistedObject(value)) {
    return {};
  }
  return Object.entries(value).reduce<Record<string, string[]>>((normalized, [key, entries]) => {
    if (isStringArray(entries)) {
      normalized[key] = unique(entries);
    }
    return normalized;
  }, {});
};

const normalizeKnowledgeChecks = (value: unknown): Record<string, KnowledgeCheckProgress> => {
  if (!isPersistedObject(value)) {
    return {};
  }
  return Object.entries(value).reduce<Record<string, KnowledgeCheckProgress>>(
    (normalized, [key, result]) => {
      if (!isPersistedObject(result)) {
        return normalized;
      }
      const { correctAnswers, totalQuestions, completedAt } = result;
      if (
        typeof correctAnswers !== 'number' ||
        !Number.isInteger(correctAnswers) ||
        correctAnswers < 0 ||
        typeof totalQuestions !== 'number' ||
        !Number.isInteger(totalQuestions) ||
        totalQuestions < 1 ||
        correctAnswers > totalQuestions ||
        typeof completedAt !== 'string'
      ) {
        return normalized;
      }
      normalized[key] = { correctAnswers, totalQuestions, completedAt };
      return normalized;
    },
    {},
  );
};

const normalizePreferences = (value: unknown): LearningProgress['preferences'] => {
  if (!isPersistedObject(value)) {
    return undefined;
  }
  const role = LEARNING_ROLES.has(value.role as LearningRole)
    ? (value.role as LearningRole)
    : undefined;
  const confidence = LEARNING_AUDIENCES.has(value.confidence as LearningAudience)
    ? (value.confidence as LearningAudience)
    : undefined;
  const goalPathId = LEARNING_PATH_IDS.has(value.goalPathId as LearningPathId)
    ? (value.goalPathId as LearningPathId)
    : undefined;
  if (!role && !confidence && !goalPathId) {
    return undefined;
  }
  return { role, confidence, goalPathId };
};

const normalizeVisit = (value: unknown): LearningVisit | undefined => {
  if (!isPersistedObject(value) || !LEARNING_VISIT_KINDS.has(value.kind as LearningVisit['kind'])) {
    return undefined;
  }
  return {
    kind: value.kind as LearningVisit['kind'],
    id: typeof value.id === 'string' ? value.id : undefined,
  };
};

export const getLegacyChecklistItemProgressKey = (index: number) => `item-${index + 1}`;
export const getLegacyLabStepProgressKey = (index: number) => `step-${index + 1}`;

export const hasCompletedLearningItem = (
  completedItems: string[],
  stableKey: string,
  legacyValues: string[],
) =>
  completedItems.includes(stableKey) ||
  legacyValues.some((legacyValue) => completedItems.includes(legacyValue));

export const parseLearningProgress = (raw: string | null): LearningProgress => {
  if (!raw) {
    return EMPTY_PROGRESS;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPersistedObject(parsed) || parsed.version !== 1) {
      return EMPTY_PROGRESS;
    }
    return {
      version: 1,
      startedPathIds: isStringArray(parsed.startedPathIds) ? unique(parsed.startedPathIds) : [],
      startedLabIds: isStringArray(parsed.startedLabIds) ? unique(parsed.startedLabIds) : [],
      completedPathIds: isStringArray(parsed.completedPathIds)
        ? unique(parsed.completedPathIds)
        : [],
      completedModuleIds: isStringArray(parsed.completedModuleIds)
        ? unique(parsed.completedModuleIds)
        : [],
      completedLabIds: isStringArray(parsed.completedLabIds) ? unique(parsed.completedLabIds) : [],
      checklistByModule: normalizeStringArrayRecord(parsed.checklistByModule),
      labStepsByLab: normalizeStringArrayRecord(parsed.labStepsByLab),
      knowledgeChecks: normalizeKnowledgeChecks(parsed.knowledgeChecks),
      preferences: normalizePreferences(parsed.preferences),
      lastVisit: normalizeVisit(parsed.lastVisit),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return EMPTY_PROGRESS;
  }
};

const withTimestamp = (progress: LearningProgress): LearningProgress => ({
  ...progress,
  updatedAt: new Date().toISOString(),
});

export const replayProgressUpdaters = (
  progress: LearningProgress,
  updaters: readonly ProgressUpdater[],
): LearningProgress =>
  updaters.reduce((current, updater) => withTimestamp(updater(current)), progress);

export const appendSyncTask = (queue: Promise<void>, task: SyncTask): Promise<void> =>
  queue
    .catch(() => undefined)
    .then(task)
    .catch(() => undefined);

export const isEmptyLearningProgress = (progress: LearningProgress): boolean =>
  progress.startedPathIds.length === 0 &&
  progress.startedLabIds.length === 0 &&
  progress.completedPathIds.length === 0 &&
  progress.completedModuleIds.length === 0 &&
  progress.completedLabIds.length === 0 &&
  Object.keys(progress.checklistByModule).length === 0 &&
  Object.keys(progress.labStepsByLab).length === 0 &&
  Object.keys(progress.knowledgeChecks).length === 0 &&
  progress.preferences == null;

export const serverProgressToLocal = (server: TLearningProgress): LearningProgress => ({
  version: 1,
  startedPathIds: unique(server.startedPathIds),
  startedLabIds: unique(server.startedLabIds),
  completedPathIds: unique(
    server.completedPaths.filter(isCurrentServerCompletion).map(({ id }) => id),
  ),
  completedModuleIds: unique(
    server.completedModules.filter(isCurrentServerCompletion).map(({ id }) => id),
  ),
  completedLabIds: unique(
    server.completedLabs.filter(isCurrentServerCompletion).map(({ id }) => id),
  ),
  checklistByModule: normalizeStringArrayRecord(server.checklistByModule),
  labStepsByLab: normalizeStringArrayRecord(server.labStepsByLab),
  knowledgeChecks: normalizeKnowledgeChecks(server.knowledgeChecks),
  preferences: normalizePreferences(server.preferences ?? undefined),
  lastVisit: normalizeVisit(server.lastVisit ?? undefined),
  updatedAt: server.updatedAt ?? undefined,
});

export const localProgressToMigrationPayload = (
  progress: LearningProgress,
  generation = 0,
  mutationId = 'legacy-migration',
  mutationCreatedAt = Date.now(),
): TMigrateLearningProgressV1Request => ({
  generation,
  mutationId,
  mutationCreatedAt,
  startedPathIds: progress.startedPathIds,
  startedLabIds: progress.startedLabIds,
  checklistByModule: progress.checklistByModule,
  labStepsByLab: progress.labStepsByLab,
  ...(progress.preferences != null
    ? {
        preferences: {
          role: progress.preferences.role ?? null,
          confidence: progress.preferences.confidence ?? null,
          goalPathId: progress.preferences.goalPathId ?? null,
        },
      }
    : {}),
  ...(progress.lastVisit != null
    ? { lastVisit: { kind: progress.lastVisit.kind, id: progress.lastVisit.id ?? null } }
    : {}),
});

export type ProgressReconciliationPlan = 'migrate' | 'adopt' | 'none';

export const isLearningProgressRequestActive = ({
  mounted,
  activeStorageKey,
  queuedStorageKey,
  activeUserId,
  queuedUserId,
}: {
  mounted: boolean;
  activeStorageKey: string;
  queuedStorageKey: string;
  activeUserId: string | null;
  queuedUserId: string | null;
}): boolean => mounted && activeStorageKey === queuedStorageKey && activeUserId === queuedUserId;

export const canFlushLearningProgress = (
  storageKey: string,
  reconciledStorageKey: string | null,
): boolean => storageKey === reconciledStorageKey;

export const shouldQueueLearningProgressOperation = (userId: string | null): boolean =>
  userId != null;

export const planProgressReconciliation = ({
  localProgress,
  serverProgress,
}: {
  localProgress: LearningProgress;
  serverProgress: TLearningProgress | null;
}): ProgressReconciliationPlan => {
  if (!isEmptyLearningProgress(localProgress) && !serverProgress?.legacyMigrationCompleted) {
    return 'migrate';
  }
  return serverProgress == null ? 'none' : 'adopt';
};

const parseOperationOutbox = (raw: string | null): PendingOperationBatch[] => {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.reduce<PendingOperationBatch[]>((batches, candidate) => {
      if (
        !isPersistedObject(candidate) ||
        typeof candidate.mutationId !== 'string' ||
        !Number.isSafeInteger(candidate.mutationCreatedAt) ||
        (candidate.telemetryRecorded !== undefined &&
          typeof candidate.telemetryRecorded !== 'boolean') ||
        (candidate.attempted !== undefined && typeof candidate.attempted !== 'boolean') ||
        !Array.isArray(candidate.operations) ||
        !candidate.operations.every(
          (operation) =>
            isPersistedObject(operation) &&
            OPERATION_TYPES.has(operation.type as TLearningProgressOperation['type']),
        )
      ) {
        return batches;
      }
      const mutationId = candidate.mutationId;
      const chunks = chunkLearningProgressOperations(
        candidate.operations as TLearningProgressOperation[],
      );
      chunks.forEach((operations, index) => {
        batches.push({
          mutationId: index === 0 ? mutationId : `${mutationId.slice(0, 120)}-${index}`,
          mutationCreatedAt: candidate.mutationCreatedAt as number,
          telemetryRecorded: (candidate.telemetryRecorded as boolean | undefined) ?? false,
          attempted: (candidate.attempted as boolean | undefined) ?? true,
          operations,
        });
      });
      return batches;
    }, []);
  } catch {
    return [];
  }
};

const getConflictProgress = (error: unknown): TLearningProgressResponse | null => {
  if (!isPersistedObject(error) || !isPersistedObject(error.response)) {
    return null;
  }
  const { status, data } = error.response;
  if (status !== 409 || !isPersistedObject(data) || !('achievements' in data)) {
    return null;
  }
  return data as TLearningProgressResponse;
};

export const isPermanentLearningProgressError = (error: unknown): boolean => {
  if (!isPersistedObject(error) || !isPersistedObject(error.response)) {
    return false;
  }
  const { status } = error.response;
  return status === 400 || status === 410 || status === 413 || status === 422;
};

export default function useLearningProgress() {
  const { user } = useAuthContext();
  const userId = user?.id ?? null;
  const langcode = useRecoilValue(store.lang);
  const storageKey = useMemo(() => getLearningProgressStorageKey(user), [user]);
  const operationStorageKey = useMemo(() => getOperationStorageKey(storageKey), [storageKey]);
  const resetStorageKey = useMemo(() => getResetStorageKey(storageKey), [storageKey]);
  const [progress, setProgress] = useState<LearningProgress>(EMPTY_PROGRESS);
  const [hydratedStorageKey, setHydratedStorageKey] = useState<string | null>(null);
  const [hadStoredProgress, setHadStoredProgress] = useState(false);
  const [reconciliationRetryVersion, setReconciliationRetryVersion] = useState(0);

  const { data: startupConfig } = useGetStartupConfig();
  const syncEnabled = startupConfig?.learningProgressSyncEnabled === true && user != null;
  const progressQuery = useLearningProgressQuery(userId, { enabled: syncEnabled });
  const operationsMutation = useApplyLearningProgressOperationsMutation(userId);
  const resetMutation = useResetLearningProgressMutation(userId);
  const migrationMutation = useMigrateLearningProgressV1Mutation(userId);

  const latestProgressRef = useRef<LearningProgress>(EMPTY_PROGRESS);
  const generationRef = useRef(0);
  const resetEpochRef = useRef(0);
  const editVersionRef = useRef(0);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const operationRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const operationRetryAttemptRef = useRef(0);
  const reconciliationRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconciliationRetryAttemptRef = useRef(0);
  const reconciledKeyRef = useRef<string | null>(null);
  const activeStorageKeyRef = useRef(storageKey);
  activeStorageKeyRef.current = storageKey;
  const activeUserIdRef = useRef(userId);
  activeUserIdRef.current = userId;
  const mountedRef = useRef(true);
  const pendingInitialUpdatersRef = useRef<ProgressUpdater[]>([]);
  const pendingResetRef = useRef<PendingReset | null>(null);
  const outboxRef = useRef<PendingOperationBatch[]>([]);
  const activeMutationIdRef = useRef<string | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const drainOutboxRef = useRef<() => void>(() => undefined);
  const operationsMutateRef = useRef(operationsMutation.mutateAsync);
  operationsMutateRef.current = operationsMutation.mutateAsync;
  const resetMutateRef = useRef(resetMutation.mutateAsync);
  resetMutateRef.current = resetMutation.mutateAsync;
  const migrationMutateRef = useRef(migrationMutation.mutateAsync);
  migrationMutateRef.current = migrationMutation.mutateAsync;
  const progressRefetchRef = useRef(progressQuery.refetch);
  progressRefetchRef.current = progressQuery.refetch;
  const langcodeRef = useRef(langcode);
  langcodeRef.current = langcode;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (reconciliationRetryTimerRef.current != null) {
        clearTimeout(reconciliationRetryTimerRef.current);
        reconciliationRetryTimerRef.current = null;
      }
      if (operationRetryTimerRef.current != null) {
        clearTimeout(operationRetryTimerRef.current);
        operationRetryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (reconciliationRetryTimerRef.current != null) {
      clearTimeout(reconciliationRetryTimerRef.current);
      reconciliationRetryTimerRef.current = null;
    }
    reconciliationRetryAttemptRef.current = 0;
    if (operationRetryTimerRef.current != null) {
      clearTimeout(operationRetryTimerRef.current);
      operationRetryTimerRef.current = null;
    }
    operationRetryAttemptRef.current = 0;
    reconciledKeyRef.current = null;
    const storedProgress = parseLearningProgress(window.localStorage.getItem(storageKey));
    pendingInitialUpdatersRef.current = [];
    pendingResetRef.current = parsePendingLearningProgressReset(
      window.localStorage.getItem(resetStorageKey),
    );
    outboxRef.current = parseOperationOutbox(window.localStorage.getItem(operationStorageKey));
    latestProgressRef.current = storedProgress;
    setProgress(storedProgress);
    setHadStoredProgress(storedProgress.updatedAt != null);
    setHydratedStorageKey(storageKey);
  }, [operationStorageKey, resetStorageKey, storageKey]);

  const adoptProgress = useCallback(
    (server: TLearningProgress, pendingUpdaters: ProgressUpdater[] = []) => {
      generationRef.current = server.generation;
      const canonical = serverProgressToLocal(server);
      const next = replayProgressUpdaters(canonical, pendingUpdaters);
      latestProgressRef.current = next;
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setProgress(next);
    },
    [storageKey],
  );

  const persistOutbox = useCallback(() => {
    if (outboxRef.current.length === 0) {
      window.localStorage.removeItem(operationStorageKey);
      return;
    }
    window.localStorage.setItem(operationStorageKey, JSON.stringify(outboxRef.current));
  }, [operationStorageKey]);

  const persistPendingReset = useCallback(() => {
    if (pendingResetRef.current == null) {
      window.localStorage.removeItem(resetStorageKey);
      return;
    }
    window.localStorage.setItem(resetStorageKey, JSON.stringify(pendingResetRef.current));
  }, [resetStorageKey]);

  const clearOperationRetry = useCallback(() => {
    if (operationRetryTimerRef.current != null) {
      clearTimeout(operationRetryTimerRef.current);
      operationRetryTimerRef.current = null;
    }
    operationRetryAttemptRef.current = 0;
  }, []);

  const scheduleOperationRetry = useCallback((isActive: () => boolean) => {
    if (operationRetryTimerRef.current != null) {
      return;
    }
    const retryDelay = getLearningProgressOperationRetryDelay(operationRetryAttemptRef.current);
    operationRetryAttemptRef.current += 1;
    operationRetryTimerRef.current = setTimeout(() => {
      operationRetryTimerRef.current = null;
      if (isActive()) {
        drainOutboxRef.current();
      }
    }, retryDelay);
  }, []);

  const drainOutbox = useCallback(() => {
    const queuedStorageKey = storageKey;
    const queuedUserId = userId;
    const isActive = () =>
      isLearningProgressRequestActive({
        mounted: mountedRef.current,
        activeStorageKey: activeStorageKeyRef.current,
        queuedStorageKey,
        activeUserId: activeUserIdRef.current,
        queuedUserId,
      });
    const execute = async () => {
      if (pendingResetRef.current != null) {
        return;
      }
      while (outboxRef.current.length > 0 && isActive()) {
        const storedBatch = outboxRef.current[0];
        const batch = refreshLearningProgressMutation(storedBatch);
        if (batch !== storedBatch) {
          outboxRef.current[0] = batch;
          persistOutbox();
        }
        if (!batch.attempted) {
          batch.attempted = true;
          persistOutbox();
        }
        const resetEpoch = resetEpochRef.current;
        activeMutationIdRef.current = batch.mutationId;
        try {
          const data = await operationsMutateRef.current({
            generation: generationRef.current,
            mutationId: batch.mutationId,
            mutationCreatedAt: batch.mutationCreatedAt,
            telemetryRecorded: batch.telemetryRecorded,
            operations: batch.operations,
            locale: langcodeRef.current,
          });
          if (!isActive()) {
            return;
          }
          if (resetEpoch !== resetEpochRef.current) {
            generationRef.current = data.progress?.generation ?? generationRef.current;
            return;
          }
          if (!removeLearningProgressBatch(outboxRef.current, batch.mutationId)) {
            return;
          }
          clearOperationRetry();
          persistOutbox();
          if (data.progress != null) {
            generationRef.current = data.progress.generation;
            if (resetEpoch === resetEpochRef.current && outboxRef.current.length === 0) {
              adoptProgress(data.progress);
            }
          }
        } catch (error) {
          if (!isActive() || resetEpoch !== resetEpochRef.current) {
            return;
          }
          const conflict = getConflictProgress(error);
          if (conflict?.progress != null) {
            clearOperationRetry();
            outboxRef.current = [];
            persistOutbox();
            generationRef.current = conflict.progress.generation;
            if (resetEpoch === resetEpochRef.current) {
              adoptProgress(conflict.progress);
            }
          } else if (isPermanentLearningProgressError(error)) {
            clearOperationRetry();
            if (canBisectLearningProgressBatch(batch)) {
              const midpoint = Math.ceil(batch.operations.length / 2);
              const batchIndex = outboxRef.current.findIndex(
                (candidate) => candidate.mutationId === batch.mutationId,
              );
              if (batchIndex < 0) {
                return;
              }
              outboxRef.current.splice(
                batchIndex,
                1,
                {
                  mutationId: createMutationId(),
                  mutationCreatedAt: Date.now(),
                  telemetryRecorded: batch.telemetryRecorded,
                  attempted: false,
                  operations: batch.operations.slice(0, midpoint),
                },
                {
                  mutationId: createMutationId(),
                  mutationCreatedAt: Date.now(),
                  telemetryRecorded: batch.telemetryRecorded,
                  attempted: false,
                  operations: batch.operations.slice(midpoint),
                },
              );
              persistOutbox();
              continue;
            }
            if (!removeLearningProgressBatch(outboxRef.current, batch.mutationId)) {
              return;
            }
            persistOutbox();
            const refreshed = await progressRefetchRef.current();
            if (!isActive()) {
              return;
            }
            if (refreshed.data?.progress != null) {
              adoptProgress(refreshed.data.progress);
            } else if (refreshed.data != null) {
              generationRef.current = 0;
              latestProgressRef.current = EMPTY_PROGRESS;
              window.localStorage.removeItem(queuedStorageKey);
              setProgress(EMPTY_PROGRESS);
            }
            continue;
          }
          scheduleOperationRetry(isActive);
          return;
        } finally {
          if (activeMutationIdRef.current === batch.mutationId) {
            activeMutationIdRef.current = null;
          }
        }
      }
    };
    syncQueueRef.current = appendSyncTask(syncQueueRef.current, execute);
  }, [
    adoptProgress,
    clearOperationRetry,
    persistOutbox,
    scheduleOperationRetry,
    storageKey,
    userId,
  ]);

  drainOutboxRef.current = drainOutbox;

  const flushOperations = useCallback(() => {
    if (syncTimerRef.current != null) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    drainOutbox();
  }, [drainOutbox]);

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current != null) {
      clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = setTimeout(flushOperations, SYNC_DEBOUNCE_MS);
  }, [flushOperations]);

  const scheduleReconciliationRetry = useCallback((isActive: () => boolean) => {
    if (reconciliationRetryTimerRef.current != null) {
      return;
    }
    const retryDelay = getLearningProgressReconciliationRetryDelay(
      reconciliationRetryAttemptRef.current,
    );
    reconciliationRetryAttemptRef.current += 1;
    reconciliationRetryTimerRef.current = setTimeout(() => {
      reconciliationRetryTimerRef.current = null;
      if (isActive()) {
        setReconciliationRetryVersion((version) => version + 1);
      }
    }, retryDelay);
  }, []);

  const drainPendingReset = useCallback(
    async (isActive: () => boolean, queuedStorageKey: string) => {
      const storedReset = pendingResetRef.current;
      const pendingReset =
        storedReset == null ? null : refreshLearningProgressMutation(storedReset);
      if (pendingReset == null || !isActive()) {
        return;
      }
      if (pendingReset !== storedReset) {
        pendingResetRef.current = pendingReset;
        persistPendingReset();
      }
      if (!pendingReset.attempted) {
        pendingReset.attempted = true;
        persistPendingReset();
      }
      if (pendingReset.generation == null) {
        pendingReset.generation = generationRef.current;
        persistPendingReset();
      }
      const resetOnce = () =>
        resetMutateRef.current({
          generation: pendingReset.generation ?? generationRef.current,
          mutationId: pendingReset.mutationId,
          mutationCreatedAt: pendingReset.mutationCreatedAt,
          telemetryRecorded: pendingReset.telemetryRecorded,
          locale: langcodeRef.current,
        });
      let data: TLearningProgressResponse;
      try {
        data = await resetOnce();
      } catch (error) {
        if (!isActive()) {
          return;
        }
        const conflict = getConflictProgress(error);
        if (isPermanentLearningProgressError(error)) {
          pendingResetRef.current = null;
          persistPendingReset();
          reconciledKeyRef.current = null;
          scheduleReconciliationRetry(isActive);
          return;
        }
        if (conflict?.progress == null) {
          reconciledKeyRef.current = null;
          scheduleReconciliationRetry(isActive);
          return;
        }
        /** A generation change proves another reset completed. Replaying this stale intent
         * against the newer generation could erase progress created after that reset. */
        data = conflict;
      }
      if (
        !isActive() ||
        data?.progress == null ||
        pendingResetRef.current?.mutationId !== pendingReset.mutationId
      ) {
        return;
      }
      pendingResetRef.current = null;
      persistPendingReset();
      if (reconciliationRetryTimerRef.current != null) {
        clearTimeout(reconciliationRetryTimerRef.current);
        reconciliationRetryTimerRef.current = null;
      }
      reconciliationRetryAttemptRef.current = 0;
      reconciledKeyRef.current = queuedStorageKey;
      adoptProgress(data.progress, pendingInitialUpdatersRef.current);
      pendingInitialUpdatersRef.current = [];
      flushOperations();
    },
    [adoptProgress, flushOperations, persistPendingReset, scheduleReconciliationRetry],
  );

  useEffect(() => {
    if (!syncEnabled) {
      return;
    }
    const flushOnHide = () => {
      if (
        document.visibilityState === 'hidden' &&
        canFlushLearningProgress(storageKey, reconciledKeyRef.current)
      ) {
        flushOperations();
      }
    };
    document.addEventListener('visibilitychange', flushOnHide);
    return () => {
      document.removeEventListener('visibilitychange', flushOnHide);
      if (syncTimerRef.current != null) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [flushOperations, storageKey, syncEnabled]);

  useEffect(() => {
    if (
      !syncEnabled ||
      progressQuery.data == null ||
      hydratedStorageKey !== storageKey ||
      reconciledKeyRef.current === storageKey
    ) {
      return;
    }
    reconciledKeyRef.current = storageKey;
    const serverProgress = progressQuery.data.progress;
    generationRef.current = serverProgress?.generation ?? 0;
    const queuedStorageKey = storageKey;
    const queuedUserId = userId;
    const isActive = () =>
      isLearningProgressRequestActive({
        mounted: mountedRef.current,
        activeStorageKey: activeStorageKeyRef.current,
        queuedStorageKey,
        activeUserId: activeUserIdRef.current,
        queuedUserId,
      });

    const reconcile = async () => {
      if (!isActive()) {
        return;
      }
      const resetEpoch = resetEpochRef.current;
      if (pendingResetRef.current != null) {
        await drainPendingReset(isActive, queuedStorageKey);
        return;
      }

      const plan = planProgressReconciliation({
        localProgress: latestProgressRef.current,
        serverProgress,
      });
      if (plan === 'migrate') {
        const includedUpdaterCount = pendingInitialUpdatersRef.current.length;
        try {
          const data = await migrationMutateRef.current({
            ...localProgressToMigrationPayload(
              latestProgressRef.current,
              generationRef.current,
              createMutationId(),
            ),
            telemetryRecorded: outboxRef.current.some((batch) => batch.telemetryRecorded),
            locale: langcodeRef.current,
          });
          if (isActive() && data.progress != null && resetEpoch === resetEpochRef.current) {
            reconciliationRetryAttemptRef.current = 0;
            adoptProgress(
              data.progress,
              pendingInitialUpdatersRef.current.slice(includedUpdaterCount),
            );
          }
        } catch (error) {
          if (!isActive()) {
            return;
          }
          const conflict = getConflictProgress(error);
          if (conflict?.progress == null) {
            reconciledKeyRef.current = null;
            scheduleReconciliationRetry(isActive);
            return;
          }
          reconciliationRetryAttemptRef.current = 0;
          outboxRef.current = [];
          persistOutbox();
          if (resetEpoch === resetEpochRef.current) {
            adoptProgress(conflict.progress);
          }
        }
      } else if (
        plan === 'adopt' &&
        serverProgress != null &&
        isActive() &&
        resetEpoch === resetEpochRef.current
      ) {
        reconciliationRetryAttemptRef.current = 0;
        adoptProgress(serverProgress, pendingInitialUpdatersRef.current);
      }
      if (!isActive()) {
        return;
      }
      pendingInitialUpdatersRef.current = [];
      flushOperations();
    };

    syncQueueRef.current = appendSyncTask(syncQueueRef.current, reconcile);
  }, [
    adoptProgress,
    drainPendingReset,
    flushOperations,
    hydratedStorageKey,
    persistOutbox,
    progressQuery.data,
    reconciliationRetryVersion,
    scheduleReconciliationRetry,
    storageKey,
    syncEnabled,
    userId,
  ]);

  useEffect(() => {
    if (startupConfig == null || syncEnabled) {
      return;
    }
    reconciledKeyRef.current = null;
    pendingInitialUpdatersRef.current = [];
  }, [startupConfig, syncEnabled]);

  const updateProgress = useCallback(
    (updater: ProgressUpdater, operationFactory?: OperationFactory) => {
      const isPendingInitialReconciliation =
        user != null &&
        (pendingResetRef.current != null ||
          (startupConfig?.learningProgressSyncEnabled !== false &&
            reconciledKeyRef.current !== storageKey));
      const current = latestProgressRef.current;
      if (isPendingInitialReconciliation) {
        pendingInitialUpdatersRef.current.push(updater);
      }
      const shouldQueueOperation = shouldQueueLearningProgressOperation(userId);
      if (operationFactory != null && shouldQueueOperation) {
        appendLearningProgressOperation(
          outboxRef.current,
          operationFactory(current),
          activeMutationIdRef.current,
          createMutationId(),
          Date.now(),
          startupConfig?.learningProgressSyncEnabled === false,
        );
        persistOutbox();
      }
      editVersionRef.current += 1;
      const next = withTimestamp(updater(current));
      latestProgressRef.current = next;
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setProgress(next);
      if (syncEnabled && !isPendingInitialReconciliation && operationFactory != null) {
        scheduleSync();
      }
    },
    [
      persistOutbox,
      scheduleSync,
      startupConfig?.learningProgressSyncEnabled,
      storageKey,
      syncEnabled,
      user,
      userId,
    ],
  );

  const startPath = useCallback(
    (pathId: string) => {
      updateProgress(
        (current) => ({
          ...current,
          startedPathIds: unique([...current.startedPathIds, pathId]),
          lastVisit: { kind: 'path', id: pathId },
        }),
        () => ({ type: 'path_started', pathId }),
      );
    },
    [updateProgress],
  );

  const startLab = useCallback(
    (labId: string) => {
      updateProgress(
        (current) => ({
          ...current,
          startedLabIds: unique([...current.startedLabIds, labId]),
          lastVisit: { kind: 'lab', id: labId },
        }),
        () => ({ type: 'lab_started', labId }),
      );
    },
    [updateProgress],
  );

  const completeModule = useCallback(
    (moduleId: string) => {
      if (!syncEnabled) {
        updateProgress((current) => ({
          ...current,
          completedModuleIds: unique([...current.completedModuleIds, moduleId]),
        }));
      }
    },
    [syncEnabled, updateProgress],
  );

  const completePath = useCallback(
    (pathId: string) => {
      if (!syncEnabled) {
        updateProgress((current) => ({
          ...current,
          completedPathIds: unique([...current.completedPathIds, pathId]),
        }));
      }
    },
    [syncEnabled, updateProgress],
  );

  const completeLab = useCallback(
    (labId: string) => {
      if (!syncEnabled) {
        updateProgress((current) => ({
          ...current,
          completedLabIds: unique([...current.completedLabIds, labId]),
        }));
      }
    },
    [syncEnabled, updateProgress],
  );

  const toggleChecklistItem = useCallback(
    (moduleId: string, item: string, legacyItems: string[] = []) => {
      updateProgress(
        (current) => {
          const completedItems = current.checklistByModule[moduleId] ?? [];
          const isCompleted = hasCompletedLearningItem(completedItems, item, legacyItems);
          const nextItems = isCompleted
            ? completedItems.filter(
                (completedItem) => completedItem !== item && !legacyItems.includes(completedItem),
              )
            : [...completedItems, item];
          return {
            ...current,
            checklistByModule: {
              ...current.checklistByModule,
              [moduleId]: unique(nextItems),
            },
          };
        },
        (current) => ({
          type: 'checklist_item_set',
          moduleId,
          itemId: item,
          completed: !hasCompletedLearningItem(
            current.checklistByModule[moduleId] ?? [],
            item,
            legacyItems,
          ),
        }),
      );
    },
    [updateProgress],
  );

  const saveKnowledgeCheck = useCallback(
    (
      checkId: string,
      selectedChoiceIds: string[],
      correctAnswers: number,
      totalQuestions: number,
      context: { moduleId?: string; labId?: string },
    ) => {
      updateProgress(
        (current) => ({
          ...current,
          knowledgeChecks: {
            ...current.knowledgeChecks,
            [checkId]: {
              correctAnswers,
              totalQuestions,
              completedAt: new Date().toISOString(),
            },
          },
        }),
        () => ({
          type: 'knowledge_check_submitted',
          knowledgeCheckId: checkId,
          selectedChoiceIds,
          moduleId: context.moduleId,
          labId: context.labId,
        }),
      );
    },
    [updateProgress],
  );

  const toggleLabStep = useCallback(
    (labId: string, step: string, legacySteps: string[] = []) => {
      updateProgress(
        (current) => {
          const completedSteps = current.labStepsByLab[labId] ?? [];
          const isCompleted = hasCompletedLearningItem(completedSteps, step, legacySteps);
          const nextSteps = isCompleted
            ? completedSteps.filter(
                (completedStep) => completedStep !== step && !legacySteps.includes(completedStep),
              )
            : [...completedSteps, step];
          return {
            ...current,
            labStepsByLab: { ...current.labStepsByLab, [labId]: unique(nextSteps) },
          };
        },
        (current) => ({
          type: 'lab_step_set',
          labId,
          stepId: step,
          completed: !hasCompletedLearningItem(
            current.labStepsByLab[labId] ?? [],
            step,
            legacySteps,
          ),
        }),
      );
    },
    [updateProgress],
  );

  const recordVisit = useCallback(
    (lastVisit: LearningVisit) => {
      updateProgress(
        (current) => ({ ...current, lastVisit }),
        () => ({
          type: 'last_visit_set',
          lastVisit: { kind: lastVisit.kind, id: lastVisit.id ?? null },
        }),
      );
    },
    [updateProgress],
  );

  const updatePreferences = useCallback(
    (preferences: NonNullable<LearningProgress['preferences']>) => {
      updateProgress(
        (current) => ({
          ...current,
          preferences: { ...current.preferences, ...preferences },
        }),
        (current) => {
          const next = { ...current.preferences, ...preferences };
          return {
            type: 'preferences_set',
            preferences: {
              role: next.role ?? null,
              confidence: next.confidence ?? null,
              goalPathId: next.goalPathId ?? null,
            },
          };
        },
      );
    },
    [updateProgress],
  );

  const resetProgress = useCallback(() => {
    if (syncTimerRef.current != null) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    clearOperationRetry();
    pendingResetRef.current =
      user != null
        ? {
            mutationId: createMutationId(),
            mutationCreatedAt: Date.now(),
            telemetryRecorded: startupConfig?.learningProgressSyncEnabled === false,
            attempted: false,
            generation: reconciledKeyRef.current === storageKey ? generationRef.current : null,
          }
        : null;
    persistPendingReset();
    outboxRef.current = [];
    resetEpochRef.current += 1;
    persistOutbox();
    editVersionRef.current += 1;
    pendingInitialUpdatersRef.current = [];
    const isPendingInitialReconciliation =
      user != null &&
      startupConfig?.learningProgressSyncEnabled !== false &&
      reconciledKeyRef.current !== storageKey;
    window.localStorage.removeItem(storageKey);
    latestProgressRef.current = EMPTY_PROGRESS;
    setProgress(EMPTY_PROGRESS);
    if (!syncEnabled || isPendingInitialReconciliation) {
      if (syncEnabled) {
        setReconciliationRetryVersion((version) => version + 1);
      }
      return;
    }
    const queuedStorageKey = storageKey;
    const queuedUserId = userId;
    const isActive = () =>
      isLearningProgressRequestActive({
        mounted: mountedRef.current,
        activeStorageKey: activeStorageKeyRef.current,
        queuedStorageKey,
        activeUserId: activeUserIdRef.current,
        queuedUserId,
      });
    const execute = async () => {
      await drainPendingReset(isActive, queuedStorageKey);
    };
    syncQueueRef.current = appendSyncTask(syncQueueRef.current, execute);
  }, [
    clearOperationRetry,
    drainPendingReset,
    persistOutbox,
    persistPendingReset,
    startupConfig?.learningProgressSyncEnabled,
    storageKey,
    syncEnabled,
    user,
    userId,
  ]);

  const achievements = progressQuery.data?.achievements ?? null;
  const pathCompletionDates = useMemo(() => {
    const dates: Record<string, string> = {};
    for (const entry of progressQuery.data?.progress?.completedPaths ?? []) {
      if (entry.source === 'server_derived') {
        dates[entry.id] = entry.completedAt;
      }
    }
    return dates;
  }, [progressQuery.data?.progress?.completedPaths]);
  const pathCompletionVersions = useMemo(() => {
    const versions: Record<string, string | null> = {};
    for (const entry of progressQuery.data?.progress?.completedPaths ?? []) {
      if (entry.source === 'server_derived') {
        versions[entry.id] = entry.contentVersion;
      }
    }
    return versions;
  }, [progressQuery.data?.progress?.completedPaths]);

  return {
    progress,
    isHydrated: hydratedStorageKey === storageKey,
    hadStoredProgress,
    achievements,
    pathCompletionDates,
    pathCompletionVersions,
    startPath,
    startLab,
    completePath,
    completeModule,
    completeLab,
    toggleChecklistItem,
    toggleLabStep,
    saveKnowledgeCheck,
    recordVisit,
    updatePreferences,
    resetProgress,
  };
}
