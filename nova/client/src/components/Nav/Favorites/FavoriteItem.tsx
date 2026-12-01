import React, { useState } from 'react';
import * as Menu from '@ariakit/react/menu';
import { Ellipsis, PinOff } from 'lucide-react';
import { DropdownPopup } from '@librechat/client';
import { EModelEndpoint } from 'librechat-data-provider';
import { useRecoilValue } from 'recoil';
import type { FavoriteModel } from '~/store/favorites';
import type t from 'librechat-data-provider';
import type { TEndpointsConfig } from 'librechat-data-provider';
import SpecIcon from '~/components/Chat/Menus/Endpoints/components/SpecIcon';
import MinimalIcon from '~/components/Endpoints/MinimalIcon';
import { useFavorites, useLocalize } from '~/hooks';
import { renderAgentAvatar, cn, getLocalizedModelSpecLabel } from '~/utils';
import store from '~/store';

type Kwargs = {
  model?: string;
  agent_id?: string;
  assistant_id?: string;
  spec?: string | null;
};

type FavoriteItemProps = {
  item: t.Agent | FavoriteModel | t.TModelSpec;
  type: 'agent' | 'model' | 'spec';
  onSelectEndpoint?: (endpoint?: EModelEndpoint | string | null, kwargs?: Kwargs) => void;
  onSelectSpec?: (spec: t.TModelSpec) => void;
  onRemoveFocus?: () => void;
  endpointsConfig?: TEndpointsConfig;
};

export default function FavoriteItem({
  item,
  type,
  onSelectEndpoint,
  onSelectSpec,
  onRemoveFocus,
  endpointsConfig,
}: FavoriteItemProps) {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const { removeFavoriteAgent, removeFavoriteModel, removeFavoriteSpec } = useFavorites();
  const [isPopoverActive, setIsPopoverActive] = useState(false);

  const handleSelect = () => {
    if (type === 'agent') {
      const agent = item as t.Agent;
      onSelectEndpoint?.(EModelEndpoint.agents, { agent_id: agent.id });
    } else if (type === 'spec') {
      onSelectSpec?.(item as t.TModelSpec);
    } else {
      const model = item as FavoriteModel;
      onSelectEndpoint?.(model.endpoint, { model: model.model });
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-testid="favorite-options-button"]')) {
      return;
    }
    handleSelect();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleSelect();
    }
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (type === 'agent') {
      removeFavoriteAgent((item as t.Agent).id);
    } else if (type === 'spec') {
      removeFavoriteSpec((item as t.TModelSpec).name);
    } else {
      const model = item as FavoriteModel;
      removeFavoriteModel(model.model, model.endpoint);
    }
    setIsPopoverActive(false);
    requestAnimationFrame(() => {
      onRemoveFocus?.();
    });
  };

  const renderIcon = () => {
    if (type === 'agent') {
      return renderAgentAvatar(item as t.Agent, { size: 'icon' });
    }
    if (type === 'spec') {
      return (
        <div className="h-5 w-5">
          <SpecIcon
            currentSpec={item as t.TModelSpec}
            endpointsConfig={endpointsConfig ?? ({} as TEndpointsConfig)}
          />
        </div>
      );
    }
    const model = item as FavoriteModel;
    return (
      <div className="h-5 w-5">
        <MinimalIcon endpoint={model.endpoint} size={20} isCreatedByUser={false} />
      </div>
    );
  };

  const getName = (): string => {
    if (type === 'agent') {
      return (item as t.Agent).name ?? '';
    }
    if (type === 'spec') {
      const spec = item as t.TModelSpec;
      return getLocalizedModelSpecLabel(spec, lang) || spec.name;
    }
    return (item as FavoriteModel).model;
  };

  const name = getName();
  const getTypeLabel = (): string => {
    if (type === 'agent') {
      return localize('com_ui_agent');
    }
    if (type === 'spec') {
      return localize('com_ui_model_spec');
    }
    return localize('com_ui_model');
  };
  const typeLabel = getTypeLabel();
  const ariaLabel = `${name} (${typeLabel})`;

  const menuId = React.useId();

  const dropdownItems = [
    {
      label: localize('com_ui_unpin'),
      onClick: handleRemove,
      icon: <PinOff className="h-4 w-4 text-text-secondary" />,
    },
  ];

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      className={cn(
        'group relative flex h-9 w-full cursor-pointer items-center justify-between rounded-lg px-2 text-sm text-text-primary outline-none hover:bg-surface-active-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
        isPopoverActive ? 'bg-surface-active-alt' : '',
      )}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      data-testid="favorite-item"
    >
      <div className="flex flex-1 items-center gap-2 truncate pr-8">
        <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
          {renderIcon()}
        </span>
        <span className="truncate">{name}</span>
      </div>

      <div
        className={cn(
          'absolute right-2 flex items-center',
          isPopoverActive
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownPopup
          portal={true}
          mountByState={true}
          isOpen={isPopoverActive}
          setIsOpen={setIsPopoverActive}
          className="z-[125]"
          trigger={
            <Menu.MenuButton
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-md border-none p-0 text-sm font-medium ring-ring-primary transition-all duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50',
                isPopoverActive
                  ? 'opacity-100'
                  : 'opacity-0 focus:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[open]:opacity-100',
              )}
              aria-label={localize('com_nav_convo_menu_options')}
              data-testid="favorite-options-button"
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
              }}
              onKeyDown={(e: React.KeyboardEvent<HTMLButtonElement>) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                }
              }}
            >
              <Ellipsis className="icon-md text-text-secondary" aria-hidden={true} />
            </Menu.MenuButton>
          }
          items={dropdownItems}
          menuId={menuId}
        />
      </div>
    </div>
  );
}
