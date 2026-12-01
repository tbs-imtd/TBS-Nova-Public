import { Globe } from 'lucide-react';
import { Spinner } from '@librechat/client';
import { useWatch, useFormContext } from 'react-hook-form';
import {
  SystemRoles,
  Permissions,
  ResourceType,
  PermissionBits,
  PermissionTypes,
  PrincipalType,
} from 'librechat-data-provider';
import type { AgentForm, AgentPanelProps } from '~/common';
import { useLocalize, useAuthContext, useHasAccess, useResourcePermissions } from '~/hooks';
import { GenericGrantAccessDialog } from '~/components/Sharing';
import { useUpdateAgentMutation } from '~/data-provider';
import AdvancedButton from './Advanced/AdvancedButton';
import VersionButton from './Version/VersionButton';
import DuplicateAgent from './DuplicateAgent';
import AdminSettings from './AdminSettings';
import DeleteButton from './DeleteButton';
import { Panel } from '~/common';

export default function AgentFooter({
  activePanel,
  createMutation,
  updateMutation,
  setActivePanel,
  setCurrentAgentId,
  isAvatarUploading = false,
}: Pick<
  AgentPanelProps,
  'setCurrentAgentId' | 'createMutation' | 'activePanel' | 'setActivePanel'
> & {
  updateMutation: ReturnType<typeof useUpdateAgentMutation>;
  isAvatarUploading?: boolean;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();

  const methods = useFormContext<AgentForm>();

  const { control } = methods;
  const agent = useWatch({ control, name: 'agent' });
  const agent_id = useWatch({ control, name: 'id' });
  const hasAccessToShareRemoteAgents = useHasAccess({
    permissionType: PermissionTypes.REMOTE_AGENTS,
    permission: Permissions.SHARE,
  });
  const {
    hasPermission,
    hasExplicitPermission,
    isAuthor,
    isLoading: permissionsLoading,
  } = useResourcePermissions(ResourceType.AGENT, agent?._id || '');
  const { hasPermission: hasRemoteAgentPermission, isLoading: remotePermissionsLoading } =
    useResourcePermissions(ResourceType.REMOTE_AGENT, agent?._id || '');

  const isOfficialAgent = agent?.governance?.isOfficial === true;
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const isOwner = isAuthor || agent?.author === user?.id;
  const isAdminViewingUnownedAgent = isAdmin && !isOwner;
  const hasAgentActionPermission = (permission: PermissionBits) =>
    isAdminViewingUnownedAgent ? hasExplicitPermission(permission) : hasPermission(permission);
  const canShareThisAgent = isOwner || hasAgentActionPermission(PermissionBits.SHARE);
  const canEditThisAgent = hasAgentActionPermission(PermissionBits.EDIT);
  const canDeleteThisAgent = hasAgentActionPermission(PermissionBits.DELETE);
  const canManageAgent = isOwner || canDeleteThisAgent;
  const canEditAgentInRegularUi = canEditThisAgent;
  const canShareRemoteAgent = hasRemoteAgentPermission(PermissionBits.SHARE);
  const isSaving = createMutation.isLoading || updateMutation.isLoading || isAvatarUploading;
  const publicShareRequiresApproval =
    agent?.governance?.status !== 'published' || agent?.visibility !== 'marketplace';
  const renderSaveButton = () => {
    if (isSaving) {
      return <Spinner className="icon-md" aria-hidden="true" />;
    }

    if (agent_id) {
      return localize('com_ui_save');
    }

    return localize('com_ui_create');
  };

  const showButtons = activePanel === Panel.builder;

  return (
    <div className="mb-1 flex w-full flex-col gap-2">
      {showButtons && <AdvancedButton setActivePanel={setActivePanel} />}
      {showButtons && agent_id && <VersionButton setActivePanel={setActivePanel} />}
      {isAdmin && !isAdminViewingUnownedAgent && showButtons && <AdminSettings />}
      {/* Context Button */}
      <div className="flex items-center justify-end gap-2">
        {canManageAgent && !permissionsLoading && (
          <DeleteButton
            agent_id={agent_id}
            setCurrentAgentId={setCurrentAgentId}
            createMutation={createMutation}
          />
        )}
        {!isOfficialAgent && canShareThisAgent && !permissionsLoading && (
          <GenericGrantAccessDialog
            resourceDbId={agent?._id}
            resourceId={agent_id}
            resourceName={agent?.name ?? ''}
            resourceType={ResourceType.AGENT}
            typeFilter={[PrincipalType.USER]}
            publicShareRequiresApproval={publicShareRequiresApproval}
            showPeoplePickerAdminSettings={false}
            protectedPrincipalIds={agent?.author ? [agent.author] : []}
          />
        )}
        {!isOfficialAgent &&
          canManageAgent &&
          canShareRemoteAgent &&
          hasAccessToShareRemoteAgents &&
          !remotePermissionsLoading &&
          agent?._id && (
            <GenericGrantAccessDialog
              resourceDbId={agent?._id}
              resourceId={agent_id}
              resourceName={agent?.name ?? ''}
              resourceType={ResourceType.REMOTE_AGENT}
            >
              <button
                type="button"
                className="btn btn-neutral border-token-border-light h-9 px-3"
                title={localize('com_ui_remote_access')}
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
              </button>
            </GenericGrantAccessDialog>
          )}
        {canEditAgentInRegularUi && !permissionsLoading && <DuplicateAgent agent_id={agent_id} />}
        {/* Submit Button */}
        <button
          className="btn btn-primary focus:shadow-outline flex h-9 w-full items-center justify-center px-4 py-2 font-semibold text-white hover:bg-gc-navy-dark focus:border-gc-navy-light"
          type="submit"
          disabled={isSaving}
          aria-busy={isSaving}
        >
          {renderSaveButton()}
        </button>
      </div>
    </div>
  );
}
