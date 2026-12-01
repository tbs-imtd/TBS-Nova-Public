import { ChevronRight } from 'lucide-react';
import type {
  LearningHubContent,
  LearningModule,
  LearningPromptTemplate,
  LearningResourceLink,
} from '~/content/learning';
import {
  AudienceBadge,
  ObjectivesSection,
  ContentSections,
  TemplatesGrid,
  ScenariosSection,
  ChecklistSection,
  ResourcesSection,
} from './components';
import { useLocalize } from '~/hooks';

export default function LearningHubModuleDetail({
  module,
  content,
  onGoToLanding,
  onCopyTemplate,
  onTryTemplate,
  onOpenResource,
}: {
  module: LearningModule;
  content: LearningHubContent;
  onGoToLanding: () => void;
  onCopyTemplate: (module: LearningModule, template: LearningPromptTemplate) => void;
  onTryTemplate: (module: LearningModule, template: LearningPromptTemplate) => void;
  onOpenResource: (resource: LearningResourceLink) => void;
}) {
  const localize = useLocalize();

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-xs text-text-secondary">
        <button
          type="button"
          onClick={onGoToLanding}
          className="font-medium transition hover:text-text-primary"
        >
          {localize('com_ui_learning_all_modules')}
        </button>
        <ChevronRight className="h-3 w-3" aria-hidden="true" />
        <span className="font-medium text-text-primary">{module.title}</span>
      </nav>

      {/* Module header */}
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-text-primary">{module.title}</h2>
            <p className="mt-1 text-sm text-text-secondary">{module.summary}</p>
          </div>
          <div className="flex items-center gap-1.5">
            {module.audiences.map((audience) => (
              <AudienceBadge key={audience} audience={audience} />
            ))}
          </div>
        </div>
      </div>

      <ObjectivesSection objectives={module.objectives} />

      <ContentSections sections={module.sections} />

      <TemplatesGrid
        templates={module.templates}
        onCopy={(template) => onCopyTemplate(module, template)}
        onTryIt={(template) => onTryTemplate(module, template)}
      />

      <ScenariosSection scenarios={module.scenarios} />

      <ChecklistSection checklist={module.checklist} />

      <ResourcesSection resources={content.resources} onOpenResource={onOpenResource} />
    </div>
  );
}
