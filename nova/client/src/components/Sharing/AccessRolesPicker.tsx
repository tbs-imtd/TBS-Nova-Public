import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { Skeleton } from '@librechat/client';
import { AccessRoleIds, ResourceType } from 'librechat-data-provider';
import { useGetAccessRolesQuery } from 'librechat-data-provider/react-query';
import type { AccessRole } from 'librechat-data-provider';
import { cn, getResourceConfig, getRoleLocalizationKeys } from '~/utils';
import { useLocalize } from '~/hooks';

interface AccessRolesPickerProps {
  id?: string;
  resourceType?: ResourceType;
  selectedRoleId?: AccessRoleIds;
  onRoleChange: (roleId: AccessRoleIds) => void;
  className?: string;
  disabled?: boolean;
}

export default function AccessRolesPicker({
  id,
  resourceType = ResourceType.AGENT,
  selectedRoleId = AccessRoleIds.AGENT_VIEWER,
  onRoleChange,
  className = '',
  disabled = false,
}: AccessRolesPickerProps) {
  const localize = useLocalize();
  const [isOpen, setIsOpen] = React.useState(false);
  const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties>();
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const { data: accessRoles, isLoading: rolesLoading } = useGetAccessRolesQuery(resourceType);
  const sortedAccessRoles = React.useMemo(() => {
    if (!accessRoles) {
      return [];
    }

    const config = getResourceConfig(resourceType);
    const roleOrder = new Map(
      [config?.defaultViewerRoleId, config?.defaultEditorRoleId, config?.defaultOwnerRoleId]
        .filter(Boolean)
        .map((roleId, index) => [roleId, index]),
    );

    return [...accessRoles].sort(
      (a, b) =>
        (roleOrder.get(a.accessRoleId) ?? Number.MAX_SAFE_INTEGER) -
        (roleOrder.get(b.accessRoleId) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [accessRoles, resourceType]);

  React.useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!pickerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  React.useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }

    const updateMenuPosition = () => {
      const picker = pickerRef.current;
      if (!picker) {
        return;
      }

      const rect = picker.getBoundingClientRect();
      const menuWidth = 280;
      const viewportPadding = 8;
      const menuHeight = menuRef.current?.offsetHeight ?? sortedAccessRoles.length * 60;
      const hasRoomBelow = rect.bottom + menuHeight + viewportPadding <= window.innerHeight;
      const hasMoreRoomBelow = window.innerHeight - rect.bottom >= rect.top;
      const top =
        hasRoomBelow || hasMoreRoomBelow
          ? rect.bottom + 4
          : Math.max(viewportPadding, rect.top - menuHeight - 4);

      setMenuStyle({
        position: 'fixed',
        top,
        left: Math.min(
          Math.max(viewportPadding, rect.right - menuWidth),
          window.innerWidth - menuWidth - viewportPadding,
        ),
        width: menuWidth,
      });
    };

    updateMenuPosition();
    const animationFrameId = window.requestAnimationFrame(updateMenuPosition);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [isOpen, sortedAccessRoles.length]);

  /** Helper function to get localized role name and description */
  const getLocalizedRoleInfo = (roleId: AccessRoleIds) => {
    const keys = getRoleLocalizationKeys(roleId);
    return {
      name: localize(keys.name),
      description: localize(keys.description),
    };
  };

  const selectedRole = sortedAccessRoles.find((role) => role.accessRoleId === selectedRoleId);
  const selectedRoleInfo = selectedRole ? getLocalizedRoleInfo(selectedRole.accessRoleId) : null;

  if (rolesLoading || !accessRoles) {
    return <Skeleton className="h-10 w-24 rounded-lg" />;
  }

  return (
    <div ref={pickerRef} className={cn('relative', className)} id={id}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={selectedRoleInfo?.description || 'Select role'}
        disabled={disabled}
        onClick={() => setIsOpen((open) => !open)}
        className={cn(
          'flex items-center justify-between gap-2 rounded-xl border border-border-light bg-transparent px-3 py-2 text-sm transition-colors hover:bg-surface-tertiary',
          disabled && 'cursor-not-allowed opacity-60 hover:bg-transparent',
        )}
      >
        <span className="font-medium">{selectedRoleInfo?.name || localize('com_ui_select')}</span>
        <ChevronDown
          className={cn('h-4 w-4 text-text-secondary transition-transform', isOpen && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-access-roles-picker-menu="true"
            style={menuStyle}
            className="pointer-events-auto z-[2000] rounded-lg border border-border-light bg-surface-primary p-1 shadow-lg"
          >
            {sortedAccessRoles.map((role: AccessRole) => {
              const localizedInfo = getLocalizedRoleInfo(role.accessRoleId);
              return (
                <button
                  key={role.accessRoleId}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onRoleChange(role.accessRoleId);
                    setIsOpen(false);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left text-sm text-text-primary outline-none transition-colors',
                    'hover:bg-surface-tertiary focus:bg-surface-tertiary focus-visible:bg-surface-tertiary',
                    role.accessRoleId === selectedRoleId && 'bg-surface-tertiary',
                  )}
                >
                  <span className="font-medium">{localizedInfo.name}</span>
                  <span className="text-xs text-text-secondary">{localizedInfo.description}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
