import {
  Rocket,
  Wand2,
  FileText,
  Layers,
  MessageSquare,
  ShieldCheck,
  BookMarked,
  SearchCheck,
  Zap,
  BookOpen,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { LearningModule } from '~/content/learning';
import AudienceBadge from './AudienceBadge';
import { useLocalize } from '~/hooks';

const iconMap: Record<string, LucideIcon> = {
  Rocket,
  Wand2,
  FileText,
  Layers,
  MessageSquare,
  ShieldCheck,
  BookMarked,
  SearchCheck,
  Zap,
  BookOpen,
};

export default function ModuleCard({
  module,
  onClick,
}: {
  module: LearningModule;
  onClick: () => void;
}) {
  const localize = useLocalize();
  const Icon = iconMap[module.icon] ?? BookOpen;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col rounded-xl border border-border-light bg-surface-secondary p-5 text-left transition-all duration-200 hover:border-border-medium hover:bg-surface-hover hover:shadow-sm"
    >
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-tertiary text-text-primary transition-colors group-hover:bg-surface-primary">
        <Icon className="h-4.5 w-4.5" aria-hidden={true} />
      </div>

      <h3 className="text-sm font-semibold text-text-primary">{module.title}</h3>
      <p className="mt-1 line-clamp-2 text-xs text-text-secondary">{module.summary}</p>

      <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-4">
        <div className="flex flex-wrap gap-1">
          {module.audiences.map((audience) => (
            <AudienceBadge key={audience} audience={audience} />
          ))}
        </div>
        <span className="text-[11px] text-text-secondary opacity-60">
          {module.templates.length} {localize('com_ui_learning_module_templates').toLowerCase()}
        </span>
      </div>
    </button>
  );
}
