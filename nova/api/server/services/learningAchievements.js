const {
  getLearningContentManifest,
  getModuleAudience,
  getLabAudience,
} = require('~/server/services/learningContentManifest');

/**
 * Derives gamification state (XP, level, weekly streak, badges) from a user's
 * LearningProgress document. Everything here is computed — never stored — so
 * badge rules can evolve and apply retroactively, and nothing is tamper-able
 * from the client.
 */

const MODULE_XP = { beginner: 50, intermediate: 75, pro: 100 };
const LAB_XP = { beginner: 75, intermediate: 100, pro: 125 };
const PATH_BONUS_XP = 100;
const CHECK_XP = 15;
const FIRST_ATTEMPT_BONUS_XP = 10;

/** Cumulative XP required to reach each level (level = index + 1). */
const LEVEL_THRESHOLDS = [0, 150, 400, 800, 1400, 2200];

const SHARPSHOOTER_TARGET = 5;
const SCHOLAR_TARGET = 5;
const STREAK_BADGES = [
  { id: 'streak-4', weeks: 4 },
  { id: 'streak-12', weeks: 12 },
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const getISOWeekKey = (date) => {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayOfWeek = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

/**
 * A streak is the run of consecutive ISO weeks with activity ending at the
 * current week, or at the previous week — activity earlier in a week keeps
 * the streak alive for the whole week, so learners are never punished for
 * not having trained *yet* this week.
 */
const getStreak = (activityWeeks, now) => {
  const weeksWithActivity = new Set(activityWeeks ?? []);
  const activeThisWeek = weeksWithActivity.has(getISOWeekKey(now));

  let cursor = activeThisWeek ? now : new Date(now.getTime() - WEEK_MS);
  let weeks = 0;
  while (weeksWithActivity.has(getISOWeekKey(cursor))) {
    weeks += 1;
    cursor = new Date(cursor.getTime() - WEEK_MS);
  }

  return { weeks, activeThisWeek };
};

const getLevelForXp = (xp) => {
  let level = 1;
  for (let index = 1; index < LEVEL_THRESHOLDS.length; index += 1) {
    if (xp >= LEVEL_THRESHOLDS[index]) {
      level = index + 1;
    }
  }
  return level;
};

const minDate = (entries) =>
  entries.reduce(
    (earliest, entry) =>
      earliest == null || entry.completedAt < earliest ? entry.completedAt : earliest,
    null,
  );

const toIso = (date) => (date == null ? null : date.toISOString());

const uniqueTrustedCompletions = (entries) => {
  const earliestById = new Map();
  for (const entry of entries ?? []) {
    if (entry.source !== 'server_derived') {
      continue;
    }
    const existing = earliestById.get(entry.id);
    if (existing == null || entry.completedAt < existing.completedAt) {
      earliestById.set(entry.id, entry);
    }
  }
  return [...earliestById.values()];
};

const uniqueTrustedChecks = (entries) => {
  const bestById = new Map();
  for (const entry of entries ?? []) {
    if (entry.source !== 'server_derived') {
      continue;
    }
    const existing = bestById.get(entry.id);
    const isPerfect = entry.correctAnswers === entry.totalQuestions;
    const existingIsPerfect =
      existing != null && existing.correctAnswers === existing.totalQuestions;
    if (
      existing == null ||
      (isPerfect && !existingIsPerfect) ||
      (isPerfect === existingIsPerfect && entry.completedAt < existing.completedAt)
    ) {
      bestById.set(entry.id, entry);
    }
  }
  return [...bestById.values()];
};

const computeLearningAchievements = (progress, now = new Date()) => {
  const manifest = getLearningContentManifest();
  const completedModules = uniqueTrustedCompletions(progress?.completedModules);
  const completedLabs = uniqueTrustedCompletions(progress?.completedLabs);
  const completedPaths = uniqueTrustedCompletions(progress?.completedPaths);
  const knowledgeChecks = uniqueTrustedChecks(progress?.knowledgeChecks);
  const activityWeeks = progress?.activityWeeks ?? [];

  let xp = 0;
  for (const entry of completedModules) {
    xp += MODULE_XP[getModuleAudience(entry.id)] ?? MODULE_XP.beginner;
  }
  for (const entry of completedLabs) {
    xp += LAB_XP[getLabAudience(entry.id)] ?? LAB_XP.beginner;
  }
  xp += completedPaths.length * PATH_BONUS_XP;

  const firstAttemptPerfects = [];
  for (const check of knowledgeChecks) {
    const isPerfect = check.correctAnswers === check.totalQuestions;
    if (!isPerfect) {
      continue;
    }
    xp += CHECK_XP;
    if ((check.firstCorrectAttempt ?? check.attempts ?? 1) === 1) {
      xp += FIRST_ATTEMPT_BONUS_XP;
      firstAttemptPerfects.push(check);
    }
  }

  const level = getLevelForXp(xp);
  const nextThreshold = LEVEL_THRESHOLDS[level] ?? null;
  const currentThreshold = LEVEL_THRESHOLDS[level - 1];
  const streak = getStreak(activityWeeks, now);

  const badges = [];
  if (completedModules.length > 0) {
    badges.push({ id: 'first-light', earnedAt: toIso(minDate(completedModules)) });
  }
  if (completedLabs.length > 0) {
    badges.push({ id: 'lab-explorer', earnedAt: toIso(minDate(completedLabs)) });
  }
  if (completedPaths.length > 0) {
    badges.push({ id: 'pathfinder', earnedAt: toIso(minDate(completedPaths)) });
  }
  if (completedModules.length >= SCHOLAR_TARGET) {
    const sorted = [...completedModules].sort((a, b) => a.completedAt - b.completedAt);
    badges.push({
      id: 'scholar',
      earnedAt: toIso(sorted[SCHOLAR_TARGET - 1]?.completedAt ?? null),
    });
  }
  if (firstAttemptPerfects.length >= SHARPSHOOTER_TARGET) {
    const sorted = [...firstAttemptPerfects].sort((a, b) => a.completedAt - b.completedAt);
    badges.push({
      id: 'sharpshooter',
      earnedAt: toIso(sorted[SHARPSHOOTER_TARGET - 1]?.completedAt ?? null),
    });
  }
  for (const entry of completedPaths) {
    badges.push({ id: `path-complete:${entry.id}`, earnedAt: toIso(entry.completedAt) });
  }
  for (const streakBadge of STREAK_BADGES) {
    if (streak.weeks >= streakBadge.weeks) {
      badges.push({ id: streakBadge.id, earnedAt: null });
    }
  }

  const manifestModuleIds = Object.keys(manifest.modules);
  const manifestLabIds = Object.keys(manifest.labs);
  const hasCatalogue = manifestModuleIds.length > 0 && manifestLabIds.length > 0;
  if (
    hasCatalogue &&
    manifestModuleIds.every((id) => completedModules.some((entry) => entry.id === id)) &&
    manifestLabIds.every((id) => completedLabs.some((entry) => entry.id === id))
  ) {
    const all = [...completedModules, ...completedLabs].sort(
      (a, b) => b.completedAt - a.completedAt,
    );
    badges.push({ id: 'fully-charted', earnedAt: toIso(all[0]?.completedAt ?? null) });
  }

  return {
    xp,
    level,
    maxLevel: LEVEL_THRESHOLDS.length,
    levelXp: xp - currentThreshold,
    nextLevelXp: nextThreshold == null ? null : nextThreshold - currentThreshold,
    streak,
    badges,
  };
};

module.exports = {
  computeLearningAchievements,
  getStreak,
  getLevelForXp,
  LEVEL_THRESHOLDS,
};
