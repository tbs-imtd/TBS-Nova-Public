import { Award, FlaskConical, Flame, Map, Sparkles, Star, Target, Telescope } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TLearningAchievements } from 'librechat-data-provider';
import type { LearningHubContent } from '~/content/learning';
import { useLocalize } from '~/hooks';

/** The Nova brand star red — reserved for achievement, per the design direction. */
const NOVA_RED = '#EB2D37';

const RANK_KEYS = [
  'com_ui_learning_rank_1',
  'com_ui_learning_rank_2',
  'com_ui_learning_rank_3',
  'com_ui_learning_rank_4',
  'com_ui_learning_rank_5',
  'com_ui_learning_rank_6',
] as const;

const BADGE_META: Record<string, { labelKey: string; icon: LucideIcon }> = {
  'first-light': { labelKey: 'com_ui_learning_badge_first_light', icon: Star },
  'lab-explorer': { labelKey: 'com_ui_learning_badge_lab_explorer', icon: FlaskConical },
  pathfinder: { labelKey: 'com_ui_learning_badge_pathfinder', icon: Map },
  scholar: { labelKey: 'com_ui_learning_badge_scholar', icon: Telescope },
  sharpshooter: { labelKey: 'com_ui_learning_badge_sharpshooter', icon: Target },
  'streak-4': { labelKey: 'com_ui_learning_badge_streak_4', icon: Flame },
  'streak-12': { labelKey: 'com_ui_learning_badge_streak_12', icon: Flame },
  'fully-charted': { labelKey: 'com_ui_learning_badge_fully_charted', icon: Sparkles },
};

const RING_RADIUS = 20;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export default function LearningAchievementsStrip({
  achievements,
  content,
}: {
  achievements: TLearningAchievements;
  content: LearningHubContent;
}) {
  const localize = useLocalize();
  if (achievements.xp === 0 && achievements.badges.length === 0) {
    return null;
  }

  const rankKey = RANK_KEYS[Math.min(achievements.level, RANK_KEYS.length) - 1];
  const nextRankKey = achievements.level < RANK_KEYS.length ? RANK_KEYS[achievements.level] : null;
  const levelFraction =
    achievements.nextLevelXp == null
      ? 1
      : Math.min(achievements.levelXp / achievements.nextLevelXp, 1);
  const badgeLabel = (badgeId: string): { label: string; icon: LucideIcon } => {
    if (badgeId.startsWith('path-complete:')) {
      const pathId = badgeId.slice('path-complete:'.length);
      const path = content.paths.find((candidate) => candidate.id === pathId);
      return { label: path?.title ?? pathId, icon: Award };
    }
    const meta = BADGE_META[badgeId];
    return { label: meta ? localize(meta.labelKey) : badgeId, icon: meta?.icon ?? Award };
  };

  return (
    <section
      aria-label={localize('com_ui_learning_achievements')}
      className="rounded-2xl border border-border-light bg-surface-secondary px-5 py-4"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 48 48" className="h-12 w-12 shrink-0" aria-hidden="true">
            <circle
              cx="24"
              cy="24"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="4"
              className="stroke-surface-tertiary"
            />
            <circle
              cx="24"
              cy="24"
              r={RING_RADIUS}
              fill="none"
              stroke={NOVA_RED}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={`${levelFraction * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
              transform="rotate(-90 24 24)"
            />
            <text
              x="24"
              y="28"
              textAnchor="middle"
              className="fill-text-primary text-[13px] font-semibold"
            >
              {achievements.level}
            </text>
          </svg>
          <div>
            <p className="text-sm font-semibold text-text-primary">{localize(rankKey)}</p>
            <p className="text-xs text-text-secondary">
              {achievements.nextLevelXp != null && nextRankKey != null
                ? localize('com_ui_learning_xp_to_next', {
                    xp: achievements.nextLevelXp - achievements.levelXp,
                    rank: localize(nextRankKey),
                  })
                : localize('com_ui_learning_xp_total', { xp: achievements.xp })}
            </p>
          </div>
        </div>

        {achievements.streak.weeks > 0 ? (
          <div className="flex items-center gap-2">
            <Flame className="h-5 w-5" style={{ color: NOVA_RED }} aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-text-primary">
                {localize('com_ui_learning_streak_weeks', { count: achievements.streak.weeks })}
              </p>
              {!achievements.streak.activeThisWeek ? (
                <p className="text-xs text-text-secondary">
                  {localize('com_ui_learning_streak_hint')}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {achievements.badges.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
            {achievements.badges.map((badge) => {
              const { label, icon: Icon } = badgeLabel(badge.id);
              return (
                <li
                  key={badge.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border-light bg-surface-primary px-2.5 py-1 text-xs font-medium text-text-primary"
                >
                  <Icon className="h-3.5 w-3.5" style={{ color: NOVA_RED }} aria-hidden="true" />
                  {label}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
