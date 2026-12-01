import { memo } from 'react';
import type { NavLink } from '~/common';
import { resolveActivePanel, useActivePanel } from '~/Providers';
import { useLocalize } from '~/hooks';

function ActivePanelContent({ links }: { links: NavLink[] }) {
  const localize = useLocalize();
  const { active } = useActivePanel();
  const effectiveActive = resolveActivePanel(active, links);
  const activeLink = links.find((link) => link.id === effectiveActive) ?? links[0];
  const Panel = activeLink?.Component;
  const title = activeLink ? localize(activeLink.title) : undefined;

  return (
    <section
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-primary-alt"
      aria-label={title}
    >
      {title != null && (
        <div className="flex flex-shrink-0 items-center px-4 py-2">
          <h2
            data-testid="active-pane-title"
            className="truncate text-lg font-bold text-text-primary"
          >
            {title}
          </h2>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {Panel != null && <Panel />}
      </div>
    </section>
  );
}

export default memo(ActivePanelContent);
