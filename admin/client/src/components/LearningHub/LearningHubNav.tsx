import type { RefObject } from 'react';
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
  GraduationCap,
  LayoutGrid,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { LearningModule } from '~/content/learning';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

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

export default function LearningHubNav({
  modules,
  activeModuleId,
  onSelectModule,
  onGoToLanding,
  onClose,
  closePanelRef,
}: {
  modules: LearningModule[];
  activeModuleId: string | null;
  onSelectModule: (module: LearningModule) => void;
  onGoToLanding: () => void;
  onClose?: () => void;
  closePanelRef?: RefObject<HTMLButtonElement>;
}) {
  const localize = useLocalize();

  return (
    <div className="flex h-full w-[260px] flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <GraduationCap className="h-4 w-4" aria-hidden={true} />
          {localize('com_ui_learning_hub')}
        </div>
        {onClose && (
          <button
            ref={closePanelRef}
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
            aria-label={localize('com_ui_close')}
          >
            <X className="h-4 w-4" aria-hidden={true} />
          </button>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
        <button
          type="button"
          onClick={onGoToLanding}
          className={cn(
            'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
            activeModuleId === null
              ? 'bg-surface-tertiary text-text-primary'
              : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
          )}
        >
          <LayoutGrid className="h-4 w-4" aria-hidden={true} />
          {localize('com_ui_learning_all_modules')}
        </button>

        <div className="my-1 border-t border-border-light" />

        {modules.map((module) => {
          const Icon = iconMap[module.icon] ?? BookOpen;
          const isActive = module.id === activeModuleId;

          return (
            <button
              key={module.id}
              type="button"
              onClick={() => onSelectModule(module)}
              className={cn(
                'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
                isActive
                  ? 'bg-surface-tertiary text-text-primary'
                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
              <span className="truncate">{module.title}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
