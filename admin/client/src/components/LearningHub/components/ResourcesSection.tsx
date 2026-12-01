import { useMemo } from 'react';
import { ExternalLink } from 'lucide-react';
import type { LearningResourceLink } from '~/content/learning';
import { useLocalize } from '~/hooks';

export default function ResourcesSection({
  resources,
  onOpenResource,
}: {
  resources: LearningResourceLink[];
  onOpenResource: (resource: LearningResourceLink) => void;
}) {
  const localize = useLocalize();

  const openAIResources = useMemo(
    () => resources.filter((r) => r.id.startsWith('openai-')),
    [resources],
  );

  const additionalResources = useMemo(
    () => resources.filter((r) => !r.id.startsWith('openai-')),
    [resources],
  );

  return (
    <section className="rounded-xl border border-border-light p-4">
      <h3 className="mb-3 text-sm font-semibold text-text-primary">
        {localize('com_ui_learning_resources')}
      </h3>

      {openAIResources.length > 0 && (
        <div className="mb-4 rounded-xl border border-border-light bg-surface-secondary p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_learning_official_guidance')}
            </span>
            <span className="rounded-full border border-border-medium bg-surface-primary px-2 py-0.5 text-[11px] font-semibold text-text-primary">
              {localize('com_ui_learning_openai_badge')}
            </span>
          </div>
          <div className="space-y-2">
            {openAIResources.map((resource) => (
              <button
                key={resource.id}
                type="button"
                onClick={() => onOpenResource(resource)}
                className="flex w-full items-start justify-between gap-3 rounded-lg border border-border-light bg-surface-primary px-3 py-3 text-left transition hover:bg-surface-hover"
              >
                <span>
                  <span className="block text-sm font-medium text-text-primary">
                    {resource.label}
                  </span>
                  <span className="mt-1 block text-xs text-text-secondary">
                    {resource.description}
                  </span>
                </span>
                <ExternalLink
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {additionalResources.length > 0 && (
        <>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
            {localize('com_ui_learning_additional_resources')}
          </h4>
          <div className="space-y-2">
            {additionalResources.map((resource) => (
              <button
                key={resource.id}
                type="button"
                onClick={() => onOpenResource(resource)}
                className="flex w-full items-start justify-between gap-3 rounded-lg border border-border-light bg-surface-secondary px-3 py-3 text-left transition hover:bg-surface-hover"
              >
                <span>
                  <span className="block text-sm font-medium text-text-primary">
                    {resource.label}
                  </span>
                  <span className="mt-1 block text-xs text-text-secondary">
                    {resource.description}
                  </span>
                </span>
                <ExternalLink
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
