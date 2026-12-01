import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import * as Collapsible from '@radix-ui/react-collapsible';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import type { LearningSection } from '~/content/learning';
import { cn } from '~/utils';

export default function ContentSections({ sections }: { sections: LearningSection[] }) {
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => new Set(sections.length > 0 ? [sections[0].title] : []),
  );

  const toggle = (title: string) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(title)) {
        next.delete(title);
      } else {
        next.add(title);
      }
      return next;
    });
  };

  return (
    <div className="space-y-2">
      {sections.map((section) => {
        const isOpen = openSections.has(section.title);
        return (
          <Collapsible.Root
            key={section.title}
            open={isOpen}
            onOpenChange={() => toggle(section.title)}
          >
            <div
              className={cn(
                'rounded-xl border border-border-light transition-colors',
                isOpen ? 'bg-surface-secondary' : 'bg-surface-primary',
              )}
            >
              <Collapsible.Trigger className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
                <h3 className="text-sm font-semibold text-text-primary">{section.title}</h3>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 text-text-secondary transition-transform duration-200',
                    isOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </Collapsible.Trigger>
              <Collapsible.Content>
                <div className="px-4 pb-4 text-sm text-text-secondary">
                  <MarkdownLite content={section.body} />
                </div>
              </Collapsible.Content>
            </div>
          </Collapsible.Root>
        );
      })}
    </div>
  );
}
