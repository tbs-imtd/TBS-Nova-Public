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

  return (
    <section
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-primary-alt"
      aria-label={activeLink ? localize(activeLink.title) : undefined}
    >
      {Panel != null && <Panel />}
    </section>
  );
}

export default memo(ActivePanelContent);
