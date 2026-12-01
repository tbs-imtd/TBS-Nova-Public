const {
  computeLearningAchievements,
  getStreak,
  getLevelForXp,
  LEVEL_THRESHOLDS,
} = require('./learningAchievements');

const NOW = new Date('2026-08-06T12:00:00.000Z');

const completion = (id, iso) => ({
  id,
  completedAt: new Date(iso),
  source: 'server_derived',
});
const check = (
  id,
  { correct = 1, total = 1, attempts = 1, iso = '2026-08-01T10:00:00.000Z' } = {},
) => ({
  id,
  correctAnswers: correct,
  totalQuestions: total,
  attempts,
  completedAt: new Date(iso),
  source: 'server_derived',
});

describe('learning achievements', () => {
  describe('getStreak', () => {
    it('counts consecutive weeks ending at the current week', () => {
      const { weeks, activeThisWeek } = getStreak(['2026-W30', '2026-W31', '2026-W32'], NOW);
      expect(weeks).toBe(3);
      expect(activeThisWeek).toBe(true);
    });

    it('keeps the streak alive through the current week without activity yet', () => {
      const { weeks, activeThisWeek } = getStreak(['2026-W30', '2026-W31'], NOW);
      expect(weeks).toBe(2);
      expect(activeThisWeek).toBe(false);
    });

    it('breaks the streak after a missed week', () => {
      expect(getStreak(['2026-W29', '2026-W30'], NOW).weeks).toBe(0);
      expect(getStreak([], NOW).weeks).toBe(0);
    });

    it('ignores non-consecutive earlier weeks', () => {
      expect(getStreak(['2026-W20', '2026-W31', '2026-W32'], NOW).weeks).toBe(2);
    });
  });

  describe('getLevelForXp', () => {
    it('maps XP to levels along the thresholds', () => {
      expect(getLevelForXp(0)).toBe(1);
      expect(getLevelForXp(LEVEL_THRESHOLDS[1] - 1)).toBe(1);
      expect(getLevelForXp(LEVEL_THRESHOLDS[1])).toBe(2);
      expect(getLevelForXp(LEVEL_THRESHOLDS.at(-1))).toBe(LEVEL_THRESHOLDS.length);
      expect(getLevelForXp(999999)).toBe(LEVEL_THRESHOLDS.length);
    });
  });

  describe('computeLearningAchievements', () => {
    it('returns a zero state without progress', () => {
      const achievements = computeLearningAchievements(null, NOW);
      expect(achievements).toMatchObject({
        xp: 0,
        level: 1,
        levelXp: 0,
        nextLevelXp: LEVEL_THRESHOLDS[1],
        streak: { weeks: 0, activeThisWeek: false },
        badges: [],
      });
    });

    it('does not award credentials or XP for legacy client-asserted completions', () => {
      const achievements = computeLearningAchievements(
        {
          completedModules: [
            {
              id: 'getting-started',
              completedAt: new Date('2026-08-01T10:00:00.000Z'),
              source: 'legacy_import',
            },
          ],
          completedLabs: [],
          completedPaths: [],
          knowledgeChecks: [],
          activityWeeks: [],
        },
        NOW,
      );
      expect(achievements.xp).toBe(0);
      expect(achievements.badges).toEqual([]);
    });

    it('weights XP by content audience from the manifest', () => {
      const achievements = computeLearningAchievements(
        {
          // getting-started is beginner (50), agents-skills-and-workflows intermediate (75)
          completedModules: [
            completion('getting-started', '2026-08-01T10:00:00.000Z'),
            completion('agents-skills-and-workflows', '2026-08-02T10:00:00.000Z'),
          ],
          completedLabs: [],
          completedPaths: [],
          knowledgeChecks: [],
          activityWeeks: [],
        },
        NOW,
      );
      expect(achievements.xp).toBe(125);
    });

    it('does not award duplicate XP when content is recertified', () => {
      const achievements = computeLearningAchievements(
        {
          completedModules: [
            completion('getting-started', '2026-07-01T10:00:00.000Z'),
            completion('getting-started', '2026-08-01T10:00:00.000Z'),
          ],
          completedLabs: [],
          completedPaths: [],
          knowledgeChecks: [],
          activityWeeks: [],
        },
        NOW,
      );
      expect(achievements.xp).toBe(50);
      expect(achievements.badges.find((badge) => badge.id === 'first-light')?.earnedAt).toBe(
        '2026-07-01T10:00:00.000Z',
      );
    });

    it('adds path bonuses and first-attempt knowledge check bonuses', () => {
      const achievements = computeLearningAchievements(
        {
          completedModules: [],
          completedLabs: [],
          completedPaths: [completion('first-15-minutes', '2026-08-01T10:00:00.000Z')],
          knowledgeChecks: [
            check('check-classification-and-mode', { attempts: 1 }),
            check('check-human-review', { attempts: 3 }),
            check('check-file-evidence', { correct: 0, total: 1 }),
          ],
          activityWeeks: [],
        },
        NOW,
      );
      // 100 path bonus + (15 + 10) first-attempt perfect + 15 retried perfect + 0 incorrect
      expect(achievements.xp).toBe(140);
    });

    it('preserves historical check mastery without double-awarding recertification', () => {
      const achievements = computeLearningAchievements(
        {
          completedModules: [],
          completedLabs: [],
          completedPaths: [],
          knowledgeChecks: [
            check('check-classification-and-mode', {
              attempts: 1,
              iso: '2026-07-01T10:00:00.000Z',
            }),
            check('check-classification-and-mode', {
              correct: 0,
              attempts: 1,
              iso: '2026-08-01T10:00:00.000Z',
            }),
          ],
          activityWeeks: [],
        },
        NOW,
      );
      expect(achievements.xp).toBe(25);
      expect(achievements.badges.find((badge) => badge.id === 'sharpshooter')).toBeUndefined();
    });

    it('awards milestone badges with earliest qualifying timestamps', () => {
      const achievements = computeLearningAchievements(
        {
          completedModules: [
            completion('getting-started', '2026-08-02T10:00:00.000Z'),
            completion('files-and-documents', '2026-08-01T10:00:00.000Z'),
          ],
          completedLabs: [completion('choose-the-right-nova', '2026-08-03T10:00:00.000Z')],
          completedPaths: [completion('first-15-minutes', '2026-08-04T10:00:00.000Z')],
          knowledgeChecks: [],
          activityWeeks: ['2026-W31', '2026-W32'],
        },
        NOW,
      );

      const byId = Object.fromEntries(achievements.badges.map((badge) => [badge.id, badge]));
      expect(byId['first-light'].earnedAt).toBe('2026-08-01T10:00:00.000Z');
      expect(byId['lab-explorer'].earnedAt).toBe('2026-08-03T10:00:00.000Z');
      expect(byId['pathfinder'].earnedAt).toBe('2026-08-04T10:00:00.000Z');
      expect(byId['path-complete:first-15-minutes'].earnedAt).toBe('2026-08-04T10:00:00.000Z');
      expect(byId['streak-4']).toBeUndefined();
      expect(byId.scholar).toBeUndefined();
    });

    it('awards sharpshooter on the fifth first-attempt perfect check', () => {
      const checks = [
        'check-classification-and-mode',
        'check-human-review',
        'check-file-evidence',
        'check-prompt-quality',
        'check-source-quality',
      ].map((id, index) => check(id, { attempts: 1, iso: `2026-08-0${index + 1}T10:00:00.000Z` }));
      const achievements = computeLearningAchievements(
        {
          completedModules: [],
          completedLabs: [],
          completedPaths: [],
          knowledgeChecks: checks,
          activityWeeks: [],
        },
        NOW,
      );

      const sharpshooter = achievements.badges.find((badge) => badge.id === 'sharpshooter');
      expect(sharpshooter?.earnedAt).toBe('2026-08-05T10:00:00.000Z');
    });

    it('awards streak badges from the weekly streak', () => {
      const achievements = computeLearningAchievements(
        {
          completedModules: [],
          completedLabs: [],
          completedPaths: [],
          knowledgeChecks: [],
          activityWeeks: ['2026-W29', '2026-W30', '2026-W31', '2026-W32'],
        },
        NOW,
      );
      expect(achievements.streak.weeks).toBe(4);
      expect(achievements.badges.some((badge) => badge.id === 'streak-4')).toBe(true);
      expect(achievements.badges.some((badge) => badge.id === 'streak-12')).toBe(false);
    });
  });
});
