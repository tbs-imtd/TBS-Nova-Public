import { ArrowLeft, ArrowUpRight, BookOpen, FlaskConical, Layers3 } from 'lucide-react';

import type {
  LearningCapability,
  LearningClassification,
  LearningHubContent,
  LearningLab,
  LearningModule,
} from '~/content/learning';
import { useLocalize } from '~/hooks';
import { availabilityLabelKeys, availabilityStyles } from './components/AvailabilityBadge';
import { cn } from '~/utils';
import type { LearningCapabilityStatus } from './learningCapabilities';
import PracticePromptWorkspace from './components/PracticePromptWorkspace';

const capabilityProductRoute: Partial<Record<LearningCapability, string>> = {
  chat: '/c/new',
  work: '/c/new',
  files: '/c/new',
  'knowledge-bases': '/c/new',
  memory: '/c/new',
  'reasoning-effort': '/c/new',
  'web-search': '/c/new',
  'deep-research': '/c/new',
  'source-analysis': '/c/new',
  agents: '/agents',
  'agent-builder': '/agents/new',
  skills: '/skills',
  subagents: '/agents/new',
  'code-interpreter': '/c/new',
  artifacts: '/c/new',
};

const classificationOrder: LearningClassification[] = ['unclassified', 'protected-b'];

const getPracticePrompt = (modules: LearningModule[], labs: LearningLab[]) =>
  labs[0]?.starterPrompt ?? modules[0]?.templates[0]?.template ?? '';

export default function LearningCapabilityDetail({
  content,
  status,
  onBack,
  onSelectModule,
  onSelectLab,
  onContinueInChat,
  onOpenHref,
}: {
  content: LearningHubContent;
  status: LearningCapabilityStatus;
  onBack: () => void;
  onSelectModule: (module: LearningModule) => void;
  onSelectLab: (lab: LearningLab) => void;
  onContinueInChat: (prompt: string) => void;
  onOpenHref: (href: string) => void;
}) {
  const localize = useLocalize();
  const relatedModules = content.modules.filter((module) =>
    module.applicability.capabilities.includes(status.capability),
  );
  const relatedLabs = content.labs.filter((lab) => lab.capabilities.includes(status.capability));
  const practicePrompt = getPracticePrompt(relatedModules, relatedLabs);
  const productRoute = capabilityProductRoute[status.capability];
  const canOpenProduct = status.state !== 'unavailable' && productRoute != null;
  const canContinueInChat = canOpenProduct && productRoute === '/c/new';

  return (
    <article className="mx-auto w-full max-w-5xl pb-10">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text-primary active:translate-y-px"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        {localize('com_ui_learning_capability_back')}
      </button>

      <header className="border-b border-border-light pb-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
              {localize('com_ui_learning_nav_capabilities')}
            </p>
            <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight text-text-primary">
              {content.labels.capabilityLabels[status.capability]}
            </h2>
            <p className="mt-3 text-pretty text-sm leading-6 text-text-secondary">
              {localize('com_ui_learning_capability_detail_description')}
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <div className="text-xs font-medium text-text-secondary">
              {localize('com_ui_learning_capability_status')}
            </div>
            <span
              className={cn(
                'mt-1.5 inline-flex rounded-md px-2.5 py-1 text-xs font-semibold',
                availabilityStyles[status.state],
              )}
            >
              {localize(availabilityLabelKeys[status.state])}
            </span>
            {canOpenProduct && productRoute !== '/c/new' && (
              <button
                type="button"
                onClick={() => onOpenHref(productRoute)}
                className="inline-flex items-center gap-2 rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-xs font-semibold text-text-primary transition hover:bg-surface-hover active:translate-y-px"
              >
                {localize('com_ui_learning_capability_continue_tool')}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="grid gap-6 border-b border-border-light py-7 md:grid-cols-[minmax(0,1.2fr),minmax(260px,0.8fr)]">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <Layers3 className="h-4 w-4" aria-hidden="true" />
            {localize('com_ui_learning_capability_what_it_does')}
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-text-secondary">
            {content.labels.capabilityDescriptions[status.capability]}
          </p>
          {status.classificationStates && (
            <div className="mt-5 border-t border-border-light pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary">
                {localize('com_ui_learning_capability_classification_matrix')}
              </h4>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                {classificationOrder.map((classification) => {
                  const classificationState = status.classificationStates?.[classification];
                  if (!classificationState) {
                    return null;
                  }
                  return (
                    <div
                      key={classification}
                      className="flex items-center justify-between gap-3 rounded-lg bg-surface-secondary px-3 py-2"
                    >
                      <dt className="text-xs font-medium text-text-primary">
                        {content.labels.classificationLabels[classification]}
                      </dt>
                      <dd
                        className={cn(
                          'rounded-md px-2 py-1 text-[11px] font-semibold',
                          availabilityStyles[classificationState],
                        )}
                      >
                        {localize(availabilityLabelKeys[classificationState])}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          )}
        </div>

        <div className="space-y-5 rounded-2xl bg-surface-secondary p-5">
          {relatedModules.length > 0 && (
            <section>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                {localize('com_ui_learning_capability_learn')}
              </div>
              <div className="mt-2 space-y-1">
                {relatedModules.slice(0, 3).map((module) => (
                  <button
                    key={module.id}
                    type="button"
                    onClick={() => onSelectModule(module)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium text-text-primary transition hover:bg-surface-hover active:translate-y-px"
                  >
                    <span>{module.title}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {relatedLabs.length > 0 && (
            <section>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                {localize('com_ui_learning_capability_practise')}
              </div>
              <div className="mt-2 space-y-1">
                {relatedLabs.slice(0, 3).map((lab) => (
                  <button
                    key={lab.id}
                    type="button"
                    onClick={() => onSelectLab(lab)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium text-text-primary transition hover:bg-surface-hover active:translate-y-px"
                  >
                    <span>{lab.title}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </section>

      {practicePrompt && (
        <div className="mt-7">
          <PracticePromptWorkspace
            initialPrompt={practicePrompt}
            onContinueInChat={canContinueInChat ? onContinueInChat : undefined}
          />
        </div>
      )}
    </article>
  );
}
