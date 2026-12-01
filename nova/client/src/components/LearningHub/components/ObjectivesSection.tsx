import { Compass } from 'lucide-react';
import { useLocalize } from '~/hooks';

export default function ObjectivesSection({ objectives }: { objectives: string[] }) {
  const localize = useLocalize();

  return (
    <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
        <Compass className="h-4 w-4" aria-hidden="true" />
        {localize('com_ui_learning_module_objectives')}
      </div>
      <ul className="space-y-2 text-sm text-text-secondary">
        {objectives.map((objective) => (
          <li key={objective} className="flex items-start gap-2.5">
            <span
              className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-green-500 dark:bg-green-400"
              aria-hidden="true"
            />
            <span>{objective}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
