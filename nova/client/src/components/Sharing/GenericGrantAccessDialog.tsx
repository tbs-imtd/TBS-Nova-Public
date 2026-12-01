import React, { useState, useEffect, useMemo } from 'react';
import { AccessRoleIds, PrincipalType, ResourceType } from 'librechat-data-provider';
import { Share2Icon, Users, Link, CopyCheck, UserX, UserCheck, Clock3 } from 'lucide-react';
import {
  Label,
  Button,
  Spinner,
  Skeleton,
  OGDialog,
  OGDialogTitle,
  OGDialogClose,
  OGDialogContent,
  OGDialogTrigger,
  useToastContext,
} from '@librechat/client';
import type { TPrincipal } from 'librechat-data-provider';
import {
  usePeoplePickerPermissions,
  useResourcePermissionState,
  useCopyToClipboard,
  useCanSharePublic,
  useAuthContext,
  useLocalize,
} from '~/hooks';
import UnifiedPeopleSearch from './PeoplePicker/UnifiedPeopleSearch';
import PeoplePickerAdminSettings from './PeoplePickerAdminSettings';
import PublicSharingToggle from './PublicSharingToggle';
import { SelectedPrincipalsList } from './PeoplePicker';
import { getRoleLocalizationKeys } from '~/utils/roles';
import { cn } from '~/utils';

const ACCESS_ROLES_PICKER_MENU_SELECTOR = '[data-access-roles-picker-menu="true"]';

type OutsideInteractionEvent = Event & {
  detail?: {
    originalEvent?: Event;
  };
};

const isAccessRolesPickerMenuTarget = (target: EventTarget | null) =>
  target instanceof Element && Boolean(target.closest(ACCESS_ROLES_PICKER_MENU_SELECTOR));

const getOutsideInteractionTarget = (event: OutsideInteractionEvent) =>
  event.detail?.originalEvent?.target ?? event.target;

export default function GenericGrantAccessDialog({
  resourceName,
  resourceDbId,
  resourceId,
  resourceType,
  onGrantAccess,
  disabled = false,
  buttonClassName,
  typeFilter,
  publicShareRequiresApproval = false,
  showPeoplePickerAdminSettings = true,
  protectedPrincipalIds = [],
  children,
}: {
  resourceDbId?: string | null;
  resourceId?: string | null;
  resourceName?: string;
  resourceType: ResourceType;
  onGrantAccess?: (shares: TPrincipal[], isPublic: boolean, publicRole?: AccessRoleIds) => void;
  disabled?: boolean;
  buttonClassName?: string;
  typeFilter?: Array<PrincipalType.USER | PrincipalType.GROUP | PrincipalType.ROLE> | null;
  publicShareRequiresApproval?: boolean;
  showPeoplePickerAdminSettings?: boolean;
  protectedPrincipalIds?: string[];
  children?: React.ReactNode;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const [isCopying, setIsCopying] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const canSharePublic = useCanSharePublic(resourceType);
  const { hasPeoplePickerAccess, peoplePickerTypeFilter } = usePeoplePickerPermissions();
  const supportsPublicSharing = resourceType !== ResourceType.AGENT;

  /** User can use the share dialog if they have people picker access OR can share publicly */
  const canUseShareDialog = hasPeoplePickerAccess || (supportsPublicSharing && canSharePublic);

  const {
    config,
    permissionsData,
    isLoadingPermissions,
    permissionsError,
    updatePermissionsMutation,
    currentShares,
    currentIsPublic,
    currentPublicRole,
    isPublic,
    setIsPublic,
    publicRole,
    setPublicRole,
  } = useResourcePermissionState(resourceType, resourceDbId, isModalOpen);

  /** State for unified list of all shares (existing + newly added) */
  const [allShares, setAllShares] = useState<TPrincipal[]>([]);
  const [hasChanges, setHasChanges] = useState(false);
  const [defaultPermissionId, setDefaultPermissionId] = useState<AccessRoleIds | undefined>(
    config?.defaultViewerRoleId,
  );
  const pendingPublicShareRequest = permissionsData?.pendingPublicShareRequest;
  const pendingPublicShareRoleLabel = useMemo(() => {
    if (!pendingPublicShareRequest?.accessRoleId) {
      return undefined;
    }

    const keys = getRoleLocalizationKeys(pendingPublicShareRequest.accessRoleId);
    return localize(keys.name);
  }, [localize, pendingPublicShareRequest?.accessRoleId]);
  const effectiveTypeFilter = typeFilter ?? peoplePickerTypeFilter;
  const userOnlySharing =
    effectiveTypeFilter?.length === 1 && effectiveTypeFilter[0] === PrincipalType.USER;
  const protectedPrincipalIdSet = useMemo(
    () => new Set(protectedPrincipalIds.filter(Boolean)),
    [protectedPrincipalIds],
  );
  const currentUserId = user?.id ?? user?._id;
  const lockedPrincipalIds = useMemo(() => (currentUserId ? [currentUserId] : []), [currentUserId]);
  const lockedPrincipalIdSet = useMemo(
    () => new Set(lockedPrincipalIds.filter(Boolean)),
    [lockedPrincipalIds],
  );
  const isProtectedPrincipal = useMemo(
    () => (principal: TPrincipal) =>
      Boolean(
        (principal.id && protectedPrincipalIdSet.has(principal.id)) ||
          (principal.idOnTheSource && protectedPrincipalIdSet.has(principal.idOnTheSource)),
      ),
    [protectedPrincipalIdSet],
  );
  const isLockedPrincipal = useMemo(
    () => (principal: TPrincipal) =>
      Boolean(
        (principal.id && lockedPrincipalIdSet.has(principal.id)) ||
          (principal.idOnTheSource && lockedPrincipalIdSet.has(principal.idOnTheSource)),
      ),
    [lockedPrincipalIdSet],
  );
  const visibleShares = useMemo(
    () => allShares.filter((share) => !isProtectedPrincipal(share)),
    [allShares, isProtectedPrincipal],
  );

  // Sync all shares with current shares when modal opens, marking existing vs new
  useEffect(() => {
    if (permissionsData && isModalOpen) {
      const shares = permissionsData.principals || [];
      setAllShares(shares.map((share) => ({ ...share, isExisting: true })));
      setHasChanges(false);
    }
  }, [permissionsData, isModalOpen]);

  const resourceUrl = config?.getResourceUrl ? config?.getResourceUrl(resourceId || '') : '';
  const copyResourceUrl = useCopyToClipboard({ text: resourceUrl });

  if (!resourceDbId) {
    return null;
  }

  // Don't render if user has no useful sharing permissions
  if (!canUseShareDialog) {
    return null;
  }

  if (!config) {
    console.error(`Unsupported resource type: ${resourceType}`);
    return null;
  }

  // Handler for adding users from search (immediate add to unified list)
  const handleAddFromSearch = (newShares: TPrincipal[]) => {
    const sharesToAdd = newShares.filter(
      (newShare) =>
        !allShares.some((existing) => existing.idOnTheSource === newShare.idOnTheSource),
    );

    const sharesWithDefaults = sharesToAdd.map((share) => ({
      ...share,
      accessRoleId: defaultPermissionId || config?.defaultViewerRoleId,
      isExisting: false, // Mark as newly added
    }));

    setAllShares((prev) => [...prev, ...sharesWithDefaults]);
    setHasChanges(true);
  };

  // Handler for removing individual shares
  const handleRemoveShare = (idOnTheSource: string) => {
    const shareToRemove = allShares.find((share) => share.idOnTheSource === idOnTheSource);
    if (
      shareToRemove &&
      (isProtectedPrincipal(shareToRemove) || isLockedPrincipal(shareToRemove))
    ) {
      return;
    }

    setAllShares(allShares.filter((share) => share.idOnTheSource !== idOnTheSource));
    setHasChanges(true);
  };

  // Handler for changing individual share permissions
  const handleRoleChange = (idOnTheSource: string, newRole: string) => {
    const shareToUpdate = allShares.find((share) => share.idOnTheSource === idOnTheSource);
    if (
      shareToUpdate &&
      (isProtectedPrincipal(shareToUpdate) || isLockedPrincipal(shareToUpdate))
    ) {
      return;
    }

    setAllShares(
      allShares.map((s) =>
        s.idOnTheSource === idOnTheSource ? { ...s, accessRoleId: newRole as AccessRoleIds } : s,
      ),
    );
    setHasChanges(true);
  };

  // Handler for public access toggle
  const handlePublicToggle = (isPublicValue: boolean) => {
    setIsPublic(isPublicValue);
    setHasChanges(true);
    if (!isPublicValue) {
      setPublicRole(config?.defaultViewerRoleId);
    }
  };

  // Handler for public role change
  const handlePublicRoleChange = (role: string) => {
    setPublicRole(role as AccessRoleIds);
    setHasChanges(true);
  };

  // Save all changes (unified save handler)
  const handleSave = async () => {
    if (!allShares.length && !isPublic && !hasChanges) {
      return;
    }

    try {
      // Calculate changes for unified list
      const originalSharesMap = new Map(
        currentShares.map((share) => [`${share.type}-${share.idOnTheSource}`, share]),
      );
      const allSharesMap = new Map(
        allShares.map((share) => [`${share.type}-${share.idOnTheSource}`, share]),
      );

      // Find newly added and updated shares
      const updated = allShares.filter((share) => {
        const key = `${share.type}-${share.idOnTheSource}`;
        const original = originalSharesMap.get(key);
        return !original || original.accessRoleId !== share.accessRoleId;
      });

      // Find removed shares
      const removed = currentShares.filter((share) => {
        const key = `${share.type}-${share.idOnTheSource}`;
        return !allSharesMap.has(key);
      });

      await updatePermissionsMutation.mutateAsync({
        resourceType,
        resourceId: resourceDbId,
        data: {
          updated,
          removed,
          public: isPublic,
          publicAccessRoleId: isPublic ? publicRole : undefined,
        },
      });

      if (onGrantAccess) {
        onGrantAccess(allShares, isPublic, publicRole);
      }

      showToast({
        message: localize('com_ui_permissions_updated_success'),
        status: 'success',
      });

      setHasChanges(false);
      setIsModalOpen(false);
    } catch (error) {
      console.error('Error updating permissions:', error);
      showToast({
        message: localize('com_ui_permissions_failed_update'),
        status: 'error',
      });
    }
  };

  const handleCancel = () => {
    // Reset to original state
    const shares = permissionsData?.principals || [];
    setAllShares(shares.map((share) => ({ ...share, isExisting: true })));
    setDefaultPermissionId(config?.defaultViewerRoleId);
    setIsPublic(currentIsPublic);
    setPublicRole(currentPublicRole || config?.defaultViewerRoleId || '');
    setHasChanges(false);
    setIsModalOpen(false);
  };

  const handleDialogOutsideInteraction = (event: OutsideInteractionEvent) => {
    if (isAccessRolesPickerMenuTarget(getOutsideInteractionTarget(event))) {
      event.preventDefault();
    }
  };

  // Validation and calculated values
  const totalCurrentShares = currentShares.length + (currentIsPublic ? 1 : 0);

  const hasProtectedOwner = resourceType === ResourceType.AGENT && protectedPrincipalIdSet.size > 0;

  // Check if there's at least one owner (user, group, public, or protected agent author)
  const hasAtLeastOneOwner =
    hasProtectedOwner ||
    allShares.some((share) => share.accessRoleId === config?.defaultOwnerRoleId) ||
    (isPublic && publicRole === config?.defaultOwnerRoleId);

  // Check if there are any changes to save
  const hasPublicChanges = isPublic !== currentIsPublic || publicRole !== currentPublicRole;
  const submitButtonActive = hasChanges || hasPublicChanges;

  // Error handling
  if (permissionsError) {
    return <div className="text-sm text-red-600">{localize('com_ui_permissions_failed_load')}</div>;
  }

  const TriggerComponent = children ? (
    children
  ) : (
    <Button
      size="sm"
      variant="outline"
      aria-label={localize('com_ui_share_var', {
        0: config?.getShareMessage(resourceName),
      })}
      type="button"
      disabled={disabled}
      className={cn('h-9', buttonClassName)}
    >
      <div className="flex min-w-[32px] items-center justify-center gap-2 text-gc-navy">
        <span className="flex h-6 w-6 items-center justify-center">
          <Share2Icon className="icon-md h-4 w-4" />
        </span>
        {totalCurrentShares > 0 && (
          <Label className="cursor-pointer text-sm font-medium text-text-secondary">
            {totalCurrentShares}
          </Label>
        )}
      </div>
    </Button>
  );

  return (
    <OGDialog open={isModalOpen} onOpenChange={setIsModalOpen} modal>
      <OGDialogTrigger asChild>{TriggerComponent}</OGDialogTrigger>
      <OGDialogContent
        className="max-h-[90vh] w-11/12 overflow-y-auto md:max-w-3xl"
        onPointerDownOutside={handleDialogOutsideInteraction}
        onInteractOutside={handleDialogOutsideInteraction}
      >
        <OGDialogTitle>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5" aria-hidden="true" />
            {localize('com_ui_share_var', {
              0: config?.getShareMessage(resourceName),
            })}
          </div>
        </OGDialogTitle>

        <div className="space-y-6 p-2">
          {/* Unified Search and Management Section */}
          <div className="space-y-4">
            {/* Search Bar with Default Permission Setting */}
            {hasPeoplePickerAccess && (
              <div className="space-y-2">
                <h4 className="mb-2 flex items-center gap-2 text-sm font-medium text-text-primary">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  {localize(
                    userOnlySharing ? 'com_ui_people_permissions' : 'com_ui_user_group_permissions',
                  )}{' '}
                  ( {visibleShares.length} )
                </h4>

                <UnifiedPeopleSearch
                  onAddPeople={handleAddFromSearch}
                  placeholder={localize(
                    userOnlySharing
                      ? 'com_ui_search_people_by_name_or_email'
                      : 'com_ui_search_people_placeholder',
                  )}
                  typeFilter={effectiveTypeFilter}
                  excludeIds={[
                    ...allShares.map((share) => share.idOnTheSource),
                    ...protectedPrincipalIds,
                  ]}
                />

                {/* Unified User/Group List */}
                {(() => {
                  if (isLoadingPermissions) {
                    return (
                      <div className="flex flex-col items-center gap-2">
                        <Skeleton className="h-[62px] w-full rounded-lg" />
                        <Skeleton className="h-[62px] w-full rounded-lg" />
                      </div>
                    );
                  }

                  if (visibleShares.length === 0) {
                    return (
                      <div className="rounded-lg border-2 border-dashed border-border-light p-8 text-center">
                        <Users className="mx-auto h-8 w-8 text-text-primary" aria-hidden="true" />
                        <p className="mt-2 text-sm text-text-primary">
                          {localize(
                            userOnlySharing
                              ? 'com_ui_no_people_access'
                              : 'com_ui_no_individual_access',
                          )}
                        </p>
                        <p className="mt-1 text-xs text-text-primary">
                          {localize('com_ui_search_above_to_add_people')}
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-2">
                      {!hasAtLeastOneOwner && hasChanges && (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-center">
                          <div className="flex items-center justify-center gap-2 text-sm text-red-600 dark:text-red-400">
                            <UserX className="h-4 w-4" aria-hidden="true" />
                            {localize('com_ui_at_least_one_owner_required')}
                          </div>
                        </div>
                      )}
                      <SelectedPrincipalsList
                        principles={visibleShares}
                        onRemoveHandler={handleRemoveShare}
                        resourceType={resourceType}
                        onRoleChange={(id, newRole) => handleRoleChange(id, newRole)}
                        lockedPrincipalIds={lockedPrincipalIds}
                      />
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {supportsPublicSharing && canSharePublic && (
            <>
              <div className="flex border-t border-border-light" />

              {pendingPublicShareRequest &&
                resourceType === ResourceType.AGENT &&
                !currentIsPublic && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-100">
                    <div className="flex items-start gap-3">
                      <Clock3 className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="text-sm font-medium">
                          {localize('com_ui_agent_share_pending_public_request')}
                        </p>
                        <p className="text-current/80 text-xs">
                          {localize('com_ui_agent_share_pending_public_request_desc')}
                        </p>
                        {pendingPublicShareRoleLabel && (
                          <p className="text-current/80 text-xs">
                            {localize('com_ui_admin_agents_pending_public_share_role', {
                              value: pendingPublicShareRoleLabel,
                            })}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

              {publicShareRequiresApproval &&
                resourceType === ResourceType.AGENT &&
                !pendingPublicShareRequest && (
                  <p className="text-xs text-text-secondary">
                    {localize('com_ui_agent_share_pending_public_request_desc')}
                  </p>
                )}

              {/* Public Access Section */}
              <PublicSharingToggle
                isPublic={isPublic}
                publicRole={publicRole}
                onPublicToggle={handlePublicToggle}
                onPublicRoleChange={handlePublicRoleChange}
                resourceType={resourceType}
                requiresApproval={publicShareRequiresApproval}
              />
            </>
          )}

          {/* Footer Actions */}
          <div className="flex justify-between pt-4">
            <div className="flex gap-2">
              {resourceId && resourceUrl && (
                <Button
                  variant="outline"
                  onClick={() => {
                    if (isCopying) return;
                    copyResourceUrl(setIsCopying);
                    showToast({
                      message: localize('com_ui_agent_url_copied'),
                      status: 'success',
                    });
                  }}
                  disabled={isCopying}
                  className={cn('shrink-0 gap-2', isCopying ? 'cursor-default' : '')}
                  aria-label={localize('com_ui_copy_url_to_clipboard')}
                  title={
                    isCopying
                      ? config?.getCopyUrlMessage()
                      : localize('com_ui_copy_url_to_clipboard')
                  }
                >
                  {isCopying ? (
                    <CopyCheck className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Link className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{localize('com_ui_copy_link')}</span>
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              {showPeoplePickerAdminSettings && <PeoplePickerAdminSettings />}
              <OGDialogClose asChild>
                <Button
                  variant="outline"
                  onClick={handleCancel}
                  aria-label={localize('com_ui_cancel')}
                >
                  {localize('com_ui_cancel')}
                </Button>
              </OGDialogClose>
              <Button
                variant="submit"
                onClick={handleSave}
                disabled={
                  updatePermissionsMutation.isLoading ||
                  !submitButtonActive ||
                  (hasChanges && !hasAtLeastOneOwner)
                }
                className="min-w-[120px]"
                aria-label={localize('com_ui_save_changes')}
              >
                {updatePermissionsMutation.isLoading ? (
                  <div className="flex items-center gap-2">
                    <Spinner className="h-4 w-4" />
                    {localize('com_ui_saving')}
                  </div>
                ) : (
                  localize('com_ui_save_changes')
                )}
              </Button>
            </div>
          </div>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
