import { useState } from 'react';
import { Button, OGDialog, OGDialogTemplate, Textarea } from '@librechat/client';
import type { ModelPolicyHistoryEntry } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

interface ModelPolicyHistoryProps {
  policies: ModelPolicyHistoryEntry[];
  publishedVersion?: number;
  canRollback: boolean;
  isRollingBack: boolean;
  onRollback: (targetVersion: number, changeSummary: string) => Promise<boolean>;
}

export default function ModelPolicyHistory({
  policies,
  publishedVersion,
  canRollback,
  isRollingBack,
  onRollback,
}: ModelPolicyHistoryProps) {
  const localize = useLocalize();
  const [targetVersion, setTargetVersion] = useState<number | null>(null);
  const [changeSummary, setChangeSummary] = useState('');

  const closeDialog = () => {
    setTargetVersion(null);
    setChangeSummary('');
  };

  const confirmRollback = async () => {
    if (targetVersion == null || changeSummary.trim() === '') {
      return;
    }
    const restored = await onRollback(targetVersion, changeSummary.trim());
    if (restored) {
      closeDialog();
    }
  };

  return (
    <section aria-labelledby="model-policy-history-heading" className="space-y-4">
      <div>
        <h3 id="model-policy-history-heading" className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_model_policy_history_title')}
        </h3>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_model_policy_history_desc')}
        </p>
      </div>

      {!canRollback && policies.length > 0 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          {localize('com_ui_admin_model_policy_rollback_draft_warning')}
        </p>
      )}

      {policies.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border-medium p-8 text-center text-sm text-text-secondary">
          {localize('com_ui_admin_model_policy_history_empty')}
        </div>
      ) : (
        <ol className="space-y-3">
          {policies.map((policy) => (
            <li
              key={policy.version}
              className="flex flex-col gap-4 rounded-lg border border-border-light bg-surface-primary p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-text-primary">
                    {localize('com_ui_admin_model_policy_version', { version: policy.version })}
                  </span>
                  <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">
                    {policy.status === 'published'
                      ? localize('com_ui_admin_model_policy_published')
                      : localize('com_ui_admin_model_policy_superseded')}
                  </span>
                </div>
                <p className="mt-1 text-sm text-text-primary">{policy.changeSummary}</p>
                <p className="mt-1 text-xs text-text-tertiary">
                  {new Date(policy.publishedAt).toLocaleString()} ·{' '}
                  {policy.publishedBy.displayName ?? policy.publishedBy.id}
                </p>
              </div>
              {policy.version !== publishedVersion && (
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  disabled={!canRollback}
                  onClick={() => setTargetVersion(policy.version)}
                >
                  {localize('com_ui_admin_model_policy_rollback')}
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}

      <OGDialog open={targetVersion != null} onOpenChange={(open) => !open && closeDialog()}>
        <OGDialogTemplate
          title={localize('com_ui_admin_model_policy_rollback_title')}
          main={
            <div className="space-y-4">
              <p className="text-sm text-text-secondary">
                {localize('com_ui_admin_model_policy_rollback_desc', {
                  version: targetVersion ?? '',
                })}
              </p>
              <label className="block text-sm font-medium text-text-primary">
                {localize('com_ui_admin_model_policy_change_summary')}
                <Textarea
                  className="mt-1.5 min-h-24"
                  value={changeSummary}
                  maxLength={500}
                  onChange={(event) => setChangeSummary(event.target.value)}
                />
              </label>
            </div>
          }
          selection={{
            selectHandler: confirmRollback,
            selectClasses: 'bg-gc-navy hover:bg-gc-navy/90 text-white',
            selectText: localize('com_ui_admin_model_policy_rollback_confirm'),
          }}
        />
      </OGDialog>
      {isRollingBack && (
        <p className="text-sm text-text-secondary" role="status">
          {localize('com_ui_admin_model_policy_rollback_progress')}
        </p>
      )}
    </section>
  );
}
