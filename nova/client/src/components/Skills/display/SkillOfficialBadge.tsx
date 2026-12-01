import { ShieldCheck } from 'lucide-react';
import type { SkillSource } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface SkillOfficialBadgeProps {
  source?: SkillSource;
  className?: string;
}

export default function SkillOfficialBadge({ source, className }: SkillOfficialBadgeProps) {
  const localize = useLocalize();

  if (source !== 'deployment') {
    return null;
  }

  const label = localize('com_ui_skill_official');

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold leading-4 text-green-900 dark:bg-green-700 dark:text-green-100',
        className,
      )}
      title={label}
      aria-label={label}
    >
      <ShieldCheck className="size-3" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
