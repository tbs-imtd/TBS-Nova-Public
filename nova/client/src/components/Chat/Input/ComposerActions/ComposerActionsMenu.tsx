import { useState } from 'react';
import * as Ariakit from '@ariakit/react';
import { MoreHorizontal } from 'lucide-react';
import { DropdownPopup, TooltipAnchor } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import useComposerActionItems from './useComposerActionItems';

export default function ComposerActionsMenu({ index }: { index: number }) {
  const localize = useLocalize();
  const [isOpen, setIsOpen] = useState(false);
  const items = useComposerActionItems(index);

  if (items.length === 0) {
    return null;
  }

  const label = localize('com_ui_more_actions');
  const trigger = (
    <TooltipAnchor
      description={label}
      render={
        <Ariakit.MenuButton
          aria-label={label}
          className={cn(
            'flex size-9 items-center justify-center rounded-full p-1 text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
            isOpen && 'bg-surface-hover text-text-primary',
          )}
        >
          <MoreHorizontal className="icon-md" aria-hidden />
        </Ariakit.MenuButton>
      }
    />
  );

  return (
    <DropdownPopup
      menuId="composer-actions-menu"
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      modal={true}
      unmountOnHide={true}
      trigger={trigger}
      items={items}
      iconClassName="mr-0"
    />
  );
}
