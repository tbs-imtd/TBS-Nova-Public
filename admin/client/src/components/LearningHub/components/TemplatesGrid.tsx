import { ClipboardCopy } from 'lucide-react';
import type { LearningPromptTemplate } from '~/content/learning';
import { useLocalize } from '~/hooks';
import TemplateCard from './TemplateCard';

export default function TemplatesGrid({
  templates,
  onCopy,
  onTryIt,
}: {
  templates: LearningPromptTemplate[];
  onCopy: (template: LearningPromptTemplate) => void;
  onTryIt: (template: LearningPromptTemplate) => void;
}) {
  const localize = useLocalize();

  if (templates.length === 0) {
    return null;
  }

  return (
    <section>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
        <ClipboardCopy className="h-4 w-4" aria-hidden="true" />
        {localize('com_ui_learning_module_templates')}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {templates.map((template) => (
          <TemplateCard
            key={template.id}
            template={template}
            onCopy={() => onCopy(template)}
            onTryIt={() => onTryIt(template)}
          />
        ))}
      </div>
    </section>
  );
}
