import * as Menu from '@ariakit/react/menu';
import { TooltipAnchor } from '@librechat/client';
import { CircleHelp } from 'lucide-react';
import { HelpResourcesMenuItems } from '~/components/Help';
import { useLocalize } from '~/hooks';

export default function HelpButton() {
  const localize = useLocalize();
  const helpLabel = localize('com_ui_help');
  const helpMenu = Menu.useMenuStore({
    focusLoop: true,
    placement: 'bottom-end',
  });

  return (
    <Menu.MenuProvider store={helpMenu}>
      <TooltipAnchor
        description={helpLabel}
        render={
          <Menu.MenuButton
            aria-label={helpLabel}
            data-testid="help-button"
            data-tour-anchor="help"
            className="hidden size-9 shrink-0 items-center justify-center rounded-lg border border-border-light bg-surface-secondary text-text-secondary transition-all hover:bg-surface-hover hover:text-text-primary focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light md:inline-flex"
          >
            <CircleHelp className="h-[18px] w-[18px]" aria-hidden="true" />
          </Menu.MenuButton>
        }
      />
      <Menu.Menu
        portal={true}
        unmountOnHide={true}
        aria-label={localize('com_ui_help_description')}
        className="account-settings-popover popover-ui z-[130] w-[244px] rounded-lg"
      >
        <HelpResourcesMenuItems />
      </Menu.Menu>
    </Menu.MenuProvider>
  );
}
