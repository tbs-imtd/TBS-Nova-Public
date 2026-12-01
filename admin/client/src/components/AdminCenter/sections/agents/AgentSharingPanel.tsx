import { PrincipalType, ResourceType } from 'librechat-data-provider';
import { useGetResourcePermissionsQuery } from 'librechat-data-provider/react-query';
import { Button } from '@librechat/client';
import type { AccessRoleIds } from 'librechat-data-provider';
import type { TAdminAgentListItem } from 'librechat-data-provider';
import { GenericGrantAccessDialog } from '~/components/Sharing';
import { useLocalize } from '~/hooks';
import { getRoleLocalizationKeys } from '~/utils/roles';
import { getAgentTitle } from './utils';

type AgentSharingPanelProps = {
  agent: TAdminAgentListItem;
};

export default function AgentSharingPanel({ agent }: AgentSharingPanelProps) {
  const localize = useLocalize();

  const permissionsQuery = useGetResourcePermissionsQuery(ResourceType.AGENT, agent._id ?? '', {
    enabled: Boolean(agent._id),
  });

  const sharingSummary = permissionsQuery.data;

  return (
    <div className="bg-surface-secondary/30 space-y-3 rounded-xl border border-border-light p-4">
      <h4 className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_admin_agents_sharing')}
      </h4>

      <div className="flex flex-wrap gap-2">
        <GenericGrantAccessDialog
          resourceDbId={agent._id}
          resourceId={agent.id}
          resourceName={getAgentTitle(agent)}
          resourceType={ResourceType.AGENT}
          typeFilter={[PrincipalType.USER]}
          protectedPrincipalIds={agent.owner?.id ? [agent.owner.id] : []}
        >
          <Button size="sm" variant="outline">
            {localize('com_ui_agent_share_manage')}
          </Button>
        </GenericGrantAccessDialog>
      </div>

      <p className="text-xs text-text-secondary">
        {localize('com_ui_admin_agents_public_access', {
          value: sharingSummary?.public ? localize('com_ui_enabled') : localize('com_ui_disabled'),
        })}
      </p>

      {(sharingSummary?.principals ?? []).length > 0 && (
        <div className="space-y-1.5">
          {(sharingSummary?.principals ?? []).map((principal) => (
            <div
              key={`${principal.type}-${principal.idOnTheSource ?? principal.id}`}
              className="rounded-lg border border-border-light bg-surface-primary px-3 py-1.5"
            >
              <p className="text-xs text-text-primary">
                {principal.name || principal.email || principal.id}
              </p>
              <p className="text-[11px] text-text-tertiary">
                {principal.type} ·{' '}
                {localize(getRoleLocalizationKeys(principal.accessRoleId as AccessRoleIds).name)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
