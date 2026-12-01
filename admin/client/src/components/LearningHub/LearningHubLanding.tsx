import type { LearningHubContent, LearningModule, LearningResourceLink } from '~/content/learning';
import { ModuleCard, ResourcesSection } from './components';

export default function LearningHubLanding({
  content,
  onSelectModule,
  onOpenResource,
}: {
  content: LearningHubContent;
  onSelectModule: (module: LearningModule) => void;
  onOpenResource: (resource: LearningResourceLink) => void;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{content.title}</h2>
        <p className="mt-1 text-sm text-text-secondary">{content.subtitle}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {content.modules.map((module) => (
          <ModuleCard key={module.id} module={module} onClick={() => onSelectModule(module)} />
        ))}
      </div>

      <ResourcesSection resources={content.resources} onOpenResource={onOpenResource} />
    </div>
  );
}
