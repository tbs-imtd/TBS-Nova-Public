import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock3, Globe2, XCircle } from 'lucide-react';
import { AccessRoleIds, QueryKeys, ResourceType } from 'librechat-data-provider';
import { useUpdateResourcePermissionsMutation } from 'librechat-data-provider/react-query';
import {
  Button,
  Input,
  OGDialog,
  OGDialogContent,
  OGDialogTitle,
  useToastContext,
} from '@librechat/client';
import type t from 'librechat-data-provider';
import { useGetAgentByIdQuery, useUnpublishAgentMutation } from '~/data-provider/Agents';
import { TranslationKeys, useLocalize } from '~/hooks';
import { cn } from '~/utils';

type Requirement = {
  key: string;
  metKey: TranslationKeys;
  missingKey: TranslationKeys;
  isMet: boolean;
};

type AgentPublicationDialogProps = {
  agent: t.Agent;
  localizedName: string;
  canRequestPublication: boolean;
  canUnpublish: boolean;
  onEditAgent: () => void;
};

const hasText = (value?: string | null) => typeof value === 'string' && value.trim().length > 0;

export default function AgentPublicationDialog({
  agent,
  localizedName,
  canRequestPublication,
  canUnpublish,
  onEditAgent,
}: AgentPublicationDialogProps) {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const publishMutation = useUpdateResourcePermissionsMutation();
  const unpublishMutation = useUnpublishAgentMutation();
  const [publishOpen, setPublishOpen] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [confirmationName, setConfirmationName] = useState('');
  const [localPendingRequest, setLocalPendingRequest] = useState(false);
  const [localUnpublished, setLocalUnpublished] = useState(false);
  const { data: latestAgent } = useGetAgentByIdQuery(agent.id, {
    enabled: publishOpen || unpublishOpen,
    refetchOnMount: true,
    staleTime: 0,
  });
  const currentAgent = latestAgent ?? agent;

  const isPublished =
    !localUnpublished &&
    currentAgent.visibility === 'marketplace' &&
    currentAgent.governance?.status === 'published';
  const hasPendingRequest =
    !localUnpublished &&
    Boolean(currentAgent.governance?.pendingPublicShareRequest || localPendingRequest);

  const requirements = useMemo<Requirement[]>(
    () => [
      {
        key: 'name_en',
        metKey: 'com_agents_publish_requirement_name_en_met',
        missingKey: 'com_agents_publish_requirement_name_en_missing',
        isMet: hasText(currentAgent.name_en),
      },
      {
        key: 'name_fr',
        metKey: 'com_agents_publish_requirement_name_fr_met',
        missingKey: 'com_agents_publish_requirement_name_fr_missing',
        isMet: hasText(currentAgent.name_fr),
      },
      {
        key: 'description_en',
        metKey: 'com_agents_publish_requirement_description_en_met',
        missingKey: 'com_agents_publish_requirement_description_en_missing',
        isMet: hasText(currentAgent.description_en),
      },
      {
        key: 'description_fr',
        metKey: 'com_agents_publish_requirement_description_fr_met',
        missingKey: 'com_agents_publish_requirement_description_fr_missing',
        isMet: hasText(currentAgent.description_fr),
      },
    ],
    [
      currentAgent.description_en,
      currentAgent.description_fr,
      currentAgent.name_en,
      currentAgent.name_fr,
    ],
  );

  const allRequirementsMet = requirements.every((requirement) => requirement.isMet);
  const normalizedConfirmationName = confirmationName.trim();
  const canConfirmUnpublish = normalizedConfirmationName === localizedName.trim();

  const invalidatePublicationQueries = () => {
    queryClient.invalidateQueries([QueryKeys.agents]);
    queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
    queryClient.invalidateQueries([QueryKeys.resourcePermissions]);
    queryClient.invalidateQueries([QueryKeys.adminAgents]);
    queryClient.invalidateQueries([QueryKeys.adminAgent, agent.id]);
    queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
  };

  const handleSubmitPublishRequest = async () => {
    if (!agent._id || !allRequirementsMet) {
      return;
    }

    try {
      await publishMutation.mutateAsync({
        resourceType: ResourceType.AGENT,
        resourceId: agent._id,
        data: {
          updated: [],
          removed: [],
          public: true,
          publicAccessRoleId: AccessRoleIds.AGENT_VIEWER,
        },
      });
      setLocalPendingRequest(true);
      setPublishOpen(false);
      invalidatePublicationQueries();
      showToast({
        message: localize('com_agents_publish_request_success'),
        status: 'success',
      });
    } catch (_error) {
      showToast({
        message: localize('com_agents_publish_request_failed'),
        status: 'error',
      });
    }
  };

  const handleUnpublish = async () => {
    if (!canConfirmUnpublish) {
      return;
    }

    try {
      await unpublishMutation.mutateAsync({
        agent_id: agent.id,
        confirmationName: normalizedConfirmationName,
      });
      setLocalUnpublished(true);
      setLocalPendingRequest(false);
      setConfirmationName('');
      setUnpublishOpen(false);
      showToast({
        message: localize('com_agents_unpublish_success'),
        status: 'success',
      });
    } catch (_error) {
      showToast({
        message: localize('com_agents_unpublish_failed'),
        status: 'error',
      });
    }
  };

  const handleEditAgent = () => {
    setPublishOpen(false);
    onEditAgent();
  };

  if (!agent._id || !agent.id) {
    return null;
  }

  if (hasPendingRequest) {
    return (
      <Button
        variant="outline"
        disabled
        className="h-11 w-full gap-2 px-4 text-sm"
        aria-label={localize('com_agents_publication_pending')}
      >
        <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{localize('com_agents_publication_pending')}</span>
      </Button>
    );
  }

  if (isPublished) {
    if (!canUnpublish) {
      return null;
    }

    return (
      <OGDialog open={unpublishOpen} onOpenChange={setUnpublishOpen}>
        <Button
          variant="outline"
          className="h-11 w-full gap-2 px-4 text-sm"
          onClick={() => setUnpublishOpen(true)}
          aria-label={localize('com_agents_unpublish_from_organization_marketplace')}
        >
          <Globe2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{localize('com_agents_unpublish_from_organization_marketplace')}</span>
        </Button>
        <OGDialogContent className="w-11/12 max-w-md">
          <OGDialogTitle>{localize('com_agents_unpublish_title')}</OGDialogTitle>
          <div className="space-y-4 p-2">
            <p className="text-sm text-text-secondary">
              {localize('com_agents_unpublish_description')}
            </p>
            <p className="text-sm text-text-secondary">
              {localize('com_agents_unpublish_reapproval_notice')}
            </p>
            <div className="space-y-2">
              <label htmlFor="agent-unpublish-confirm-name" className="text-sm font-medium">
                {localize('com_agents_unpublish_confirm_label', { name: localizedName })}
              </label>
              <Input
                id="agent-unpublish-confirm-name"
                value={confirmationName}
                onChange={(event) => setConfirmationName(event.target.value)}
                aria-label={localize('com_agents_unpublish_confirm_aria')}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setUnpublishOpen(false)}>
                {localize('com_ui_cancel')}
              </Button>
              <Button
                variant="destructive"
                onClick={handleUnpublish}
                disabled={!canConfirmUnpublish || unpublishMutation.isLoading}
              >
                {localize('com_agents_unpublish_submit')}
              </Button>
            </div>
          </div>
        </OGDialogContent>
      </OGDialog>
    );
  }

  if (!canRequestPublication) {
    return null;
  }

  return (
    <OGDialog open={publishOpen} onOpenChange={setPublishOpen}>
      <Button
        variant="outline"
        className="h-11 w-full gap-2 px-4 text-sm"
        onClick={() => setPublishOpen(true)}
        aria-label={localize('com_agents_publish_to_organization_marketplace')}
      >
        <Globe2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{localize('com_agents_publish_to_organization_marketplace')}</span>
      </Button>
      <OGDialogContent className="w-11/12 max-w-md">
        <OGDialogTitle>{localize('com_agents_publish_title')}</OGDialogTitle>
        <div className="space-y-4 p-2">
          <p className="text-sm text-text-secondary">
            {localize('com_agents_publish_description')}
          </p>
          <div className="space-y-2 rounded-lg border border-border-light p-3">
            {requirements.map((requirement) => {
              const Icon = requirement.isMet ? CheckCircle2 : XCircle;
              const statusKey = requirement.isMet ? requirement.metKey : requirement.missingKey;
              return (
                <div key={requirement.key} className="flex items-start gap-2 text-sm">
                  <Icon
                    className={cn(
                      'mt-0.5 h-4 w-4 shrink-0',
                      requirement.isMet ? '' : 'text-red-600',
                    )}
                    style={requirement.isMet ? { color: '#64DD17' } : undefined}
                    aria-hidden="true"
                  />
                  <span>{localize(statusKey)}</span>
                </div>
              );
            })}
          </div>
          {!allRequirementsMet && (
            <p className="text-xs text-text-secondary">
              {localize('com_agents_publish_missing_requirements')}
            </p>
          )}
          <div className="flex justify-between gap-2 pt-2">
            {!allRequirementsMet ? (
              <Button variant="outline" onClick={handleEditAgent}>
                {localize('com_agents_builder_edit_button')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button
                variant="submit"
                onClick={handleSubmitPublishRequest}
                disabled={!allRequirementsMet || publishMutation.isLoading}
              >
                {localize('com_agents_publish_submit_request')}
              </Button>
            </div>
          </div>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
