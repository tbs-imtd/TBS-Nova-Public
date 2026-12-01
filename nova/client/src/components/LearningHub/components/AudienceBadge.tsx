import type { LearningAudience } from '~/content/learning';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const audienceKeyMap: Record<LearningAudience, TranslationKeys> = {
  beginner: 'com_ui_learning_level_beginner',
  intermediate: 'com_ui_learning_level_intermediate',
  pro: 'com_ui_learning_level_pro',
};

const badgeClassMap: Record<LearningAudience, string> = {
  beginner: 'bg-green-100 text-green-800 dark:bg-green-500/10 dark:text-green-400',
  intermediate: 'bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-400',
  pro: 'bg-violet-100 text-violet-800 dark:bg-violet-500/10 dark:text-violet-400',
};

export default function AudienceBadge({
  audience,
  className,
}: {
  audience: LearningAudience;
  className?: string;
}) {
  const localize = useLocalize();

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        badgeClassMap[audience],
        className,
      )}
    >
      {localize(audienceKeyMap[audience])}
    </span>
  );
}
