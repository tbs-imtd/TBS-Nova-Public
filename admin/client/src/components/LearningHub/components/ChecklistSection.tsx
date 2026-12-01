import { ClipboardCheck } from 'lucide-react';
import { useLocalize } from '~/hooks';

export default function ChecklistSection({ checklist }: { checklist: string[] }) {
  const localize = useLocalize();

  if (checklist.length === 0) {
    return null;
  }

  return (
    <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
        <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
        {localize('com_ui_learning_module_checklist')}
      </div>
      <ul className="space-y-2 text-sm text-text-secondary">
        {checklist.map((item) => (
          <li key={item} className="flex items-start gap-2.5">
            <span className="mt-0.5 text-green-600 dark:text-green-400" aria-hidden="true">
              {'\u2713'}
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
