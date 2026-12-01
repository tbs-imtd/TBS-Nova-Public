import { useState } from 'react';
import { Button, Input, Label, OGDialog, OGDialogTemplate, Textarea } from '@librechat/client';
import type {
  TAdminAgentListItem,
  TAdminAgentGovernanceUpdateRequest,
  AgentGovernanceStatus,
} from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import {
  formatDate,
  getAgentConfirmationNames,
  getAgentTitle,
  hasCompleteBilingualMetadata,
} from './utils';

type AgentGovernanceActionsProps = {
  agent: TAdminAgentListItem;
  onAction: (payload: TAdminAgentGovernanceUpdateRequest) => void;
  onRestore?: () => void;
  isLoading?: boolean;
};

export default function AgentGovernanceActions({
  agent,
  onAction,
  onRestore,
  isLoading,
}: AgentGovernanceActionsProps) {
  const localize = useLocalize();
  const [disabledReason, setDisabledReason] = useState(agent.governance?.disabledReason ?? '');
  const [dangerAction, setDangerAction] = useState<'archive' | 'disable' | null>(null);
  const [confirmationName, setConfirmationName] = useState('');

  const status = (agent.governance?.status ?? 'draft') as AgentGovernanceStatus;
  const isOfficial = agent.governance?.isOfficial === true;
  const isDeleted = status === 'deleted';
  const visibility = agent.visibility ?? 'private';
  const hasPendingMarketplaceRequest = Boolean(agent.governance?.pendingPublicShareRequest);
  const needsReview = hasPendingMarketplaceRequest || status === 'in_review';
  const isMarketplaceListed = status === 'published' && visibility === 'marketplace';
  const isMarketplaceUnavailable =
    visibility === 'marketplace' && (status === 'disabled' || status === 'archived');
  const hasBilingualMetadata = hasCompleteBilingualMetadata(agent);
  const canPublishToMarketplace =
    !isDeleted &&
    !needsReview &&
    !isMarketplaceListed &&
    !isMarketplaceUnavailable &&
    hasBilingualMetadata;
  const canApproveMarketplace = needsReview && hasBilingualMetadata;
  const showBilingualPublishWarning =
    !hasBilingualMetadata && !isDeleted && !isMarketplaceListed && !isMarketplaceUnavailable;
  let marketplaceStatusLabel = localize('com_ui_admin_agents_marketplace_not_listed');

  if (needsReview) {
    marketplaceStatusLabel = localize('com_ui_admin_agents_marketplace_pending');
  } else if (isMarketplaceListed) {
    marketplaceStatusLabel = localize('com_ui_admin_agents_marketplace_listed');
  } else if (isMarketplaceUnavailable) {
    marketplaceStatusLabel = localize('com_ui_admin_agents_marketplace_unavailable');
  }

  const confirmationNames = getAgentConfirmationNames(agent);
  const expectedName = confirmationNames[0] ?? getAgentTitle(agent);
  const canConfirmDangerAction =
    confirmationNames.includes(confirmationName.trim()) &&
    (dangerAction !== 'disable' || disabledReason.trim().length > 0) &&
    !isLoading;

  const closeDangerDialog = () => {
    setDangerAction(null);
    setConfirmationName('');
    setDisabledReason(agent.governance?.disabledReason ?? '');
  };

  const confirmDangerAction = () => {
    if (!dangerAction || !canConfirmDangerAction) {
      return;
    }

    onAction(
      dangerAction === 'disable'
        ? { status: 'disabled', disabledReason: disabledReason.trim() }
        : { status: 'archived' },
    );
    closeDangerDialog();
  };
  let marketplaceStep = 1;
  if (isMarketplaceListed) {
    marketplaceStep = 3;
  } else if (needsReview) {
    marketplaceStep = 2;
  }
  const getProgressStepClass = (step: number) =>
    step <= marketplaceStep
      ? 'border-gc-navy bg-gc-navy text-white'
      : 'border-border-medium bg-surface-primary text-text-tertiary';

  return (
    <div className="space-y-3">
      <section className="bg-surface-secondary/30 space-y-4 rounded-xl border border-border-light p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
            {localize('com_ui_admin_agents_marketplace_listing')}
          </h4>
          {needsReview && (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
              {localize('com_ui_admin_agents_needs_review')}
            </span>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-sm font-medium text-text-primary">{marketplaceStatusLabel}</p>
          <p className="text-xs text-text-secondary">
            {localize('com_ui_admin_agents_marketplace_listing_help')}
          </p>
        </div>

        <div className="grid grid-cols-[auto_1fr_auto_1fr_auto] items-start gap-2">
          {[1, 2, 3].map((step) => (
            <div key={step} className="contents">
              <div className="flex flex-col items-center gap-1 text-center">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold ${getProgressStepClass(step)}`}
                >
                  {step}
                </span>
                <span className="text-[11px] text-text-secondary">
                  {localize(
                    `com_ui_admin_agents_review_step_${step}` as Parameters<typeof localize>[0],
                  )}
                </span>
              </div>
              {step < 3 && (
                <div
                  className={`mt-3 h-0.5 ${step < marketplaceStep ? 'bg-gc-navy' : 'bg-border-medium'}`}
                />
              )}
            </div>
          ))}
        </div>

        {hasPendingMarketplaceRequest && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-100">
            {agent.governance?.pendingPublicShareRequest?.requestedBy && (
              <p>
                {localize('com_ui_admin_agents_pending_public_share_requested_by', {
                  value: agent.governance.pendingPublicShareRequest.requestedBy,
                })}
              </p>
            )}
            {agent.governance?.pendingPublicShareRequest?.requestedAt && (
              <p>
                {localize('com_ui_admin_agents_pending_public_share_requested_at', {
                  value: formatDate(agent.governance.pendingPublicShareRequest.requestedAt),
                })}
              </p>
            )}
          </div>
        )}

        {showBilingualPublishWarning && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-100">
            {localize('com_ui_admin_agents_bilingual_required_publish')}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {needsReview && (
            <>
              <Button
                size="sm"
                variant="submit"
                onClick={() =>
                  onAction({ status: 'published', visibility: 'marketplace', disabledReason: null })
                }
                disabled={isLoading || !canApproveMarketplace}
              >
                {localize('com_ui_admin_agents_approve')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction({ status: 'draft', clearPendingPublicShareRequest: true })}
                disabled={isLoading}
              >
                {localize('com_ui_admin_agents_reject')}
              </Button>
            </>
          )}
          {isMarketplaceListed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAction({ status: 'draft', visibility: 'private' })}
              disabled={isLoading}
            >
              {localize('com_ui_admin_agents_unpublish_marketplace')}
            </Button>
          )}
          {!isDeleted && !needsReview && !isMarketplaceListed && !isMarketplaceUnavailable && (
            <Button
              size="sm"
              variant="submit"
              onClick={() =>
                onAction({ status: 'published', visibility: 'marketplace', disabledReason: null })
              }
              disabled={isLoading || !canPublishToMarketplace}
            >
              {localize('com_ui_admin_agents_publish_marketplace')}
            </Button>
          )}
        </div>

        <div className="border-t border-border-light pt-3">
          <p className="mb-2 text-xs text-text-secondary">
            {localize('com_ui_admin_agents_official_designation_help')}
          </p>
          <Button
            size="sm"
            variant={isOfficial ? 'outline' : 'submit'}
            onClick={() => onAction({ isOfficial: !isOfficial })}
            disabled={isLoading || isDeleted || !isMarketplaceListed}
          >
            {isOfficial
              ? localize('com_ui_admin_agents_remove_official')
              : localize('com_ui_admin_agents_mark_official')}
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-red-300 bg-red-50/70 p-4 text-red-950 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-100">
        <div>
          <h4 className="text-xs font-medium uppercase tracking-wide">
            {localize('com_ui_admin_agents_danger_zone')}
          </h4>
          <p className="mt-1 text-xs text-red-800 dark:text-red-200">
            {localize('com_ui_admin_agents_danger_zone_help')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === 'published' && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setDangerAction('disable')}
              disabled={isLoading}
            >
              {localize('com_ui_admin_agents_disable')}
            </Button>
          )}
          {!isDeleted && status !== 'archived' && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setDangerAction('archive')}
              disabled={isLoading}
            >
              {localize('com_ui_admin_agents_archive')}
            </Button>
          )}
          {status === 'disabled' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAction({ status: 'published', disabledReason: null })}
              disabled={isLoading}
            >
              {localize('com_ui_admin_agents_reenable')}
            </Button>
          )}
          {status === 'archived' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAction({ status: 'draft' })}
              disabled={isLoading}
            >
              {localize('com_ui_admin_agents_restore')}
            </Button>
          )}
          {isDeleted && (
            <Button
              size="sm"
              variant="outline"
              onClick={onRestore}
              disabled={isLoading || !onRestore}
            >
              {localize('com_ui_admin_agents_restore')}
            </Button>
          )}
        </div>

        {status === 'disabled' && agent.governance?.disabledReason && (
          <p className="text-sm">
            <span className="font-medium">{localize('com_ui_admin_agents_disabled_reason')}:</span>{' '}
            {agent.governance.disabledReason}
          </p>
        )}
      </section>

      <OGDialog open={dangerAction !== null} onOpenChange={(open) => !open && closeDangerDialog()}>
        <OGDialogTemplate
          title={localize(
            dangerAction === 'disable'
              ? 'com_ui_admin_agents_confirm_disable_title'
              : 'com_ui_admin_agents_confirm_archive_title',
          )}
          className="max-w-[520px]"
          main={
            <div className="space-y-4">
              <p className="text-sm text-text-secondary">
                {localize('com_ui_admin_agents_danger_confirm_help')}
              </p>
              {dangerAction === 'disable' && (
                <div className="space-y-2">
                  <Label htmlFor="admin-agent-disabled-reason">
                    {localize('com_ui_admin_agents_disabled_reason')}
                  </Label>
                  <Textarea
                    id="admin-agent-disabled-reason"
                    rows={3}
                    value={disabledReason}
                    onChange={(event) => setDisabledReason(event.target.value)}
                    placeholder={localize('com_ui_admin_agents_disabled_reason_placeholder')}
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="admin-agent-danger-confirmation">
                  {localize('com_ui_admin_agents_name_confirmation', { value: expectedName })}
                </Label>
                <Input
                  id="admin-agent-danger-confirmation"
                  value={confirmationName}
                  onChange={(event) => setConfirmationName(event.target.value)}
                  autoComplete="off"
                />
              </div>
            </div>
          }
          selection={
            <Button
              variant="destructive"
              onClick={confirmDangerAction}
              disabled={!canConfirmDangerAction}
            >
              {dangerAction === 'disable'
                ? localize('com_ui_admin_agents_disable')
                : localize('com_ui_admin_agents_archive')}
            </Button>
          }
        />
      </OGDialog>
    </div>
  );
}
