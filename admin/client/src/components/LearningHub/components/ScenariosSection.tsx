import { BookOpen } from 'lucide-react';
import type { LearningScenario } from '~/content/learning';
import { useLocalize } from '~/hooks';
import ScenarioCard from './ScenarioCard';

export default function ScenariosSection({ scenarios }: { scenarios: LearningScenario[] }) {
  const localize = useLocalize();

  if (scenarios.length === 0) {
    return null;
  }

  return (
    <section>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
        <BookOpen className="h-4 w-4" aria-hidden="true" />
        {localize('com_ui_learning_module_scenarios')}
      </div>
      <div className="space-y-2">
        {scenarios.map((scenario) => (
          <ScenarioCard key={scenario.id} scenario={scenario} />
        ))}
      </div>
    </section>
  );
}
