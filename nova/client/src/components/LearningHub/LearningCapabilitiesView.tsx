import { ArrowRight, CheckCircle2, CircleAlert, CircleMinus, Info, Shapes } from 'lucide-react';

import type { LearningCapability, LearningHubContent } from '~/content/learning/types';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import type { LearningCapabilityState, LearningCapabilityStatus } from './learningCapabilities';
import { LEARNING_TILE_INTERACTION_CLASS } from './learningTileStyles';

const stateMeta = {
  available: {
    labelKey: 'com_ui_learning_available',
    descriptionKey: 'com_ui_learning_available_description',
    icon: CheckCircle2,
    iconClass: 'text-green-600 dark:text-green-400',
  },
  conditional: {
    labelKey: 'com_ui_learning_conditional',
    descriptionKey: 'com_ui_learning_conditional_description',
    icon: CircleAlert,
    iconClass: 'text-amber-600 dark:text-amber-400',
  },
  unavailable: {
    labelKey: 'com_ui_learning_unavailable',
    descriptionKey: 'com_ui_learning_unavailable_description',
    icon: CircleMinus,
    iconClass: 'text-text-secondary',
  },
} as const;

const stateOrder: LearningCapabilityState[] = ['available', 'conditional', 'unavailable'];

export default function LearningCapabilitiesView({
  content,
  statuses,
  onSelectCapability,
}: {
  content: LearningHubContent;
  statuses: LearningCapabilityStatus[];
  onSelectCapability: (capability: LearningCapability) => void;
}) {
  const localize = useLocalize();

  return (
    <div className="mx-auto w-full max-w-5xl pb-10">
      <header className="border-b border-border-light pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
          {localize('com_ui_learning_nav_capabilities')}
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-text-primary">
          {localize('com_ui_learning_capabilities_title')}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
          {localize('com_ui_learning_capabilities_description')}
        </p>
      </header>

      <div className="my-5 flex gap-3 rounded-xl bg-surface-secondary px-4 py-3 text-sm text-text-secondary">
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-gc-navy dark:text-gc-navy-light"
          aria-hidden="true"
        />
        <p className="text-xs leading-5">{localize('com_ui_learning_capabilities_notice')}</p>
      </div>

      <div className="space-y-8">
        {stateOrder.map((state) => {
          const matchingStatuses = statuses.filter((status) => status.state === state);
          if (matchingStatuses.length === 0) {
            return null;
          }
          const meta = stateMeta[state];
          const StateIcon = meta.icon;

          return (
            <section key={state} aria-labelledby={`capability-state-${state}`}>
              <div className="flex items-start gap-3">
                <StateIcon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${meta.iconClass}`}
                  aria-hidden="true"
                />
                <div>
                  <h3
                    id={`capability-state-${state}`}
                    className="text-sm font-semibold text-text-primary"
                  >
                    {localize(meta.labelKey)}
                  </h3>
                  <p className="mt-0.5 text-xs leading-5 text-text-secondary">
                    {localize(meta.descriptionKey)}
                  </p>
                </div>
              </div>

              <div className="-mx-4 mt-3 grid border-y border-border-light sm:grid-cols-2">
                {matchingStatuses.map((status, index) => {
                  const relatedModule = content.modules.find((module) =>
                    module.applicability.capabilities.includes(status.capability),
                  );
                  return (
                    <button
                      key={status.capability}
                      type="button"
                      onClick={() => onSelectCapability(status.capability)}
                      className={cn(
                        'group flex min-h-20 items-start justify-between gap-4 border-border-light px-4 py-4 text-left',
                        LEARNING_TILE_INTERACTION_CLASS,
                        index % 2 === 0 && 'sm:border-r',
                        index > 0 && 'border-t',
                        index === 1 && 'sm:border-t-0',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-text-primary">
                          {content.labels.capabilityLabels[status.capability]}
                        </div>
                        {relatedModule && (
                          <div className="mt-1 text-xs leading-5 text-text-secondary">
                            {localize('com_ui_learning_covered_in')} {relatedModule.title}
                          </div>
                        )}
                      </div>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <footer className="mt-8 flex items-start gap-3 border-t border-border-light pt-5 text-xs leading-5 text-text-secondary">
        <Shapes className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>{localize('com_ui_learning_capabilities_footer')}</p>
      </footer>
    </div>
  );
}
