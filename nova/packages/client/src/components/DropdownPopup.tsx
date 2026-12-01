import React from 'react';
import * as Ariakit from '@ariakit/react';
import { ChevronRight } from 'lucide-react';
import type * as t from '~/common';
import { cn } from '~/utils';
import './Dropdown.css';

interface DropdownProps {
  keyPrefix?: string;
  trigger: React.ReactNode;
  items: t.MenuItemProps[];
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  className?: string;
  iconClassName?: string;
  itemClassName?: string;
  itemVariant?: 'default' | 'composer';
  sameWidth?: boolean;
  anchor?: { x: string; y: string };
  gutter?: number;
  modal?: boolean;
  portal?: boolean;
  preserveTabOrder?: boolean;
  focusLoop?: boolean;
  menuId: string;
  mountByState?: boolean;
  unmountOnHide?: boolean;
  finalFocus?: React.RefObject<HTMLElement>;
  placement?: NonNullable<Parameters<typeof Ariakit.useMenuStore>[0]>['placement'];
  flip?: Ariakit.MenuProps['flip'];
  getAnchorRect?: Ariakit.MenuProps['getAnchorRect'];
  style?: React.CSSProperties;
}

type MenuProps = Omit<
  DropdownProps,
  'trigger' | 'isOpen' | 'setIsOpen' | 'focusLoop' | 'mountByState'
> &
  Ariakit.MenuProps;

interface MenuItemRowContentProps {
  item: t.MenuItemProps;
  itemVariant: NonNullable<DropdownProps['itemVariant']>;
  iconClassName?: string;
  className: string;
}

function MenuItemRowContent({
  item,
  itemVariant,
  iconClassName,
  className,
}: MenuItemRowContentProps) {
  return (
    <span className={className}>
      {item.icon != null && (
        <span
          className={cn(
            'shrink-0',
            itemVariant === 'composer' ? 'flex size-5 items-center justify-center' : 'mr-2 size-4',
            iconClassName,
          )}
          aria-hidden="true"
        >
          {item.icon}
        </span>
      )}
      <span className="flex min-w-0 items-baseline gap-3">
        <span className={cn('shrink-0', itemVariant === 'composer' && 'font-medium')}>
          {item.label}
        </span>
        {item.description != null && (
          <span
            className={cn(
              'truncate font-normal text-text-secondary',
              itemVariant === 'composer' ? 'text-sm' : 'text-xs leading-4',
            )}
          >
            {item.description}
          </span>
        )}
      </span>
    </span>
  );
}

const DropdownPopup: React.FC<DropdownProps> = ({
  trigger,
  isOpen,
  setIsOpen,
  focusLoop,
  mountByState,
  placement,
  ...props
}) => {
  const menu = Ariakit.useMenuStore({ open: isOpen, setOpen: setIsOpen, focusLoop, placement });
  if (mountByState) {
    return (
      <Ariakit.MenuProvider store={menu}>
        {trigger}
        {isOpen && <Menu {...props} />}
      </Ariakit.MenuProvider>
    );
  }
  return (
    <Ariakit.MenuProvider store={menu}>
      {trigger}
      <Menu {...props} />
    </Ariakit.MenuProvider>
  );
};

const Menu: React.FC<MenuProps> = ({
  items,
  menuId,
  keyPrefix,
  className,
  iconClassName,
  itemClassName,
  itemVariant = 'default',
  modal,
  portal,
  sameWidth,
  gutter = 8,
  finalFocus,
  unmountOnHide,
  preserveTabOrder,
  ...props
}) => {
  const menuStore = Ariakit.useMenuStore();
  const menu = Ariakit.useMenuContext();
  const [expandedSubmenu, setExpandedSubmenu] = React.useState<string | null>(null);
  return (
    <Ariakit.Menu
      id={menuId}
      modal={modal}
      gutter={gutter}
      portal={portal}
      sameWidth={sameWidth}
      finalFocus={finalFocus}
      unmountOnHide={unmountOnHide}
      preserveTabOrder={preserveTabOrder}
      className={cn('popover-ui z-40', className)}
      {...props}
    >
      {items
        .filter((item) => item.show !== false)
        .map((item, index) => {
          if (item.content != null) {
            return (
              <React.Fragment key={`${keyPrefix ?? ''}${index}-${item.id ?? ''}-content`}>
                {item.content}
              </React.Fragment>
            );
          }
          const { subItems, submenuContent } = item;
          if (item.separate === true) {
            return <Ariakit.MenuSeparator key={index} className="my-1 h-px border-border-medium" />;
          }
          if (itemVariant === 'composer' && submenuContent != null) {
            const submenuKey = `${keyPrefix ?? ''}${index}-${item.id ?? ''}`;
            const isExpanded = expandedSubmenu === submenuKey;
            const submenuRegionId = `${menuId}-${index}-submenu`;
            return (
              <React.Fragment key={`${submenuKey}-inline`}>
                <Ariakit.MenuItem
                  id={item.id}
                  hideOnClick={false}
                  disabled={item.disabled}
                  aria-expanded={isExpanded}
                  aria-controls={submenuRegionId}
                  className={cn(
                    'group flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-text-primary outline-none hover:bg-surface-hover focus:bg-surface-hover',
                    itemClassName,
                    item.className,
                  )}
                  onClick={(event) => {
                    event.preventDefault();
                    setExpandedSubmenu(isExpanded ? null : submenuKey);
                  }}
                >
                  <MenuItemRowContent
                    item={item}
                    itemVariant={itemVariant}
                    iconClassName={iconClassName}
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                  />
                  <ChevronRight
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0 text-text-secondary transition-transform duration-150',
                      isExpanded && 'rotate-90',
                    )}
                  />
                </Ariakit.MenuItem>
                {isExpanded && (
                  <div
                    id={submenuRegionId}
                    role="group"
                    className="mb-1 ml-10 border-l border-border-light py-1 pl-3 pr-2"
                  >
                    {submenuContent}
                  </div>
                )}
              </React.Fragment>
            );
          }
          if ((subItems && subItems.length > 0) || submenuContent != null) {
            return (
              <Ariakit.MenuProvider
                store={menuStore}
                key={`${keyPrefix ?? ''}${index}-${item.id ?? ''}-provider`}
              >
                <Ariakit.MenuButton
                  className={cn(
                    'group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg text-sm text-text-primary outline-none hover:bg-surface-hover focus:bg-surface-hover',
                    itemVariant === 'composer'
                      ? 'min-h-10 px-3 py-2'
                      : 'px-3 py-3.5 md:px-2.5 md:py-2',
                    itemClassName,
                  )}
                  disabled={item.disabled}
                  id={item.id}
                  render={item.render}
                  ref={item.ref}
                  // hideOnClick={item.hideOnClick}
                >
                  <MenuItemRowContent
                    item={item}
                    itemVariant={itemVariant}
                    iconClassName={iconClassName}
                    className="flex min-w-0 items-center gap-2.5"
                  />
                  <Ariakit.MenuButtonArrow className="stroke-1 text-base opacity-75" />
                </Ariakit.MenuButton>
                {submenuContent != null ? (
                  <Ariakit.Menu
                    id={`${menuId}-${index}`}
                    gutter={12}
                    portal={true}
                    modal={true}
                    unmountOnHide={true}
                    className="popover-ui z-[70] flex w-64 flex-col"
                  >
                    {submenuContent}
                  </Ariakit.Menu>
                ) : (
                  <Menu
                    items={subItems ?? []}
                    menuId={`${menuId}-${index}`}
                    key={`${keyPrefix ?? ''}${index}-${item.id ?? ''}`}
                    gutter={12}
                    portal={true}
                    itemVariant={itemVariant}
                  />
                )}
              </Ariakit.MenuProvider>
            );
          }

          return (
            <Ariakit.MenuItem
              key={`${keyPrefix ?? ''}${index}-${item.id ?? ''}`}
              id={item.id}
              className={cn(
                'group flex w-full cursor-pointer items-center gap-2 rounded-lg text-sm text-text-primary outline-none hover:bg-surface-hover focus:bg-surface-hover',
                itemVariant === 'composer' ? 'min-h-10 px-3 py-2' : 'px-3 py-3.5 md:px-2.5 md:py-2',
                itemClassName,
                item.className,
              )}
              disabled={item.disabled}
              render={item.render}
              ref={item.ref}
              hideOnClick={item.hideOnClick}
              aria-haspopup={item.ariaHasPopup}
              aria-controls={item.ariaControls}
              aria-label={item.ariaLabel}
              aria-checked={item.ariaChecked}
              {...(item.ariaChecked !== undefined ? { role: 'menuitemcheckbox' } : {})}
              onClick={(event) => {
                event.preventDefault();
                if (item.onClick) {
                  item.onClick(event);
                }
                if (item.hideOnClick === false) {
                  return;
                }
                menu?.hide();
              }}
            >
              <MenuItemRowContent
                item={item}
                itemVariant={itemVariant}
                iconClassName={iconClassName}
                className="flex min-w-0 flex-1 items-center gap-2.5"
              />
              {itemVariant === 'composer' && item.ariaChecked !== undefined && (
                <Ariakit.MenuItemCheck
                  checked={item.ariaChecked}
                  className="ml-auto shrink-0 text-gc-navy dark:text-gc-navy-light"
                />
              )}
              {item.kbd != null && (
                <kbd className="ml-auto hidden font-sans text-xs text-black/50 group-hover:inline group-focus:inline dark:text-white/50">
                  ⌘{item.kbd}
                </kbd>
              )}
            </Ariakit.MenuItem>
          );
        })}
    </Ariakit.Menu>
  );
};

export default DropdownPopup;
