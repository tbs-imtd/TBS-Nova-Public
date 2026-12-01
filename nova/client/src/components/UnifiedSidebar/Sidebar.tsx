import { memo } from 'react';
import type { NavLink } from '~/common';
import ExpandedPanel from './ExpandedPanel';
import ActivePanelContent from './ActivePanelContent';
import PaneHeader from './PaneHeader';
import { useElementSize, useLocalize } from '~/hooks';
import { cn } from '~/utils';

function Sidebar({
  links,
  expanded,
  onCollapse,
  onExpand,
  onResizeStart,
  onResizeKeyboard,
  minimumWidth,
}: {
  links: NavLink[];
  expanded: boolean;
  onCollapse: () => void;
  onExpand: () => void;
  onResizeStart: (e: React.MouseEvent) => void;
  onResizeKeyboard: (direction: 'shrink' | 'grow') => void;
  minimumWidth: number;
}) {
  const localize = useLocalize();
  const { ref, width } = useElementSize<HTMLDivElement>();

  return (
    <>
      <div ref={ref} className="flex h-full w-full flex-col overflow-hidden">
        {expanded && <PaneHeader onCollapse={onCollapse} />}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <ExpandedPanel
            links={links}
            expanded={expanded}
            onCollapse={onCollapse}
            onExpand={onExpand}
          />
          <nav
            className={cn(
              'flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-primary-alt',
              expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
            style={{ transition: expanded ? 'opacity 200ms ease 80ms' : 'opacity 150ms ease' }}
            aria-hidden={!expanded}
          >
            <ActivePanelContent links={links} />
          </nav>
        </div>
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={localize('com_ui_resize_sidebar')}
        aria-hidden={!expanded}
        aria-valuenow={Math.max(minimumWidth, width)}
        aria-valuemin={minimumWidth}
        aria-valuemax={Math.max(minimumWidth, window.innerWidth * 0.4)}
        tabIndex={expanded ? 0 : -1}
        className={cn(
          'absolute right-0 top-0 z-10 h-full w-1 cursor-col-resize transition-colors hover:bg-border-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gc-navy-light active:bg-border-heavy',
          expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        style={{ transition: expanded ? 'opacity 200ms ease 80ms' : 'opacity 150ms ease' }}
        onMouseDown={onResizeStart}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onResizeKeyboard('shrink');
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            onResizeKeyboard('grow');
          }
        }}
      />
    </>
  );
}

export default memo(Sidebar);
