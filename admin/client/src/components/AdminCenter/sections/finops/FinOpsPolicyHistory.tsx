import { useState } from 'react';
import { Button, OGDialog, OGDialogTemplate, Textarea } from '@librechat/client';
import type { FinOpsPolicyHistoryEntry } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { formatCAD } from './finOpsUtils';

type Props = {
  policies: FinOpsPolicyHistoryEntry[];
  publishedVersion?: number;
  canRollback: boolean;
  isRollingBack: boolean;
  onRollback: (targetVersion: number, changeSummary: string) => Promise<boolean>;
};

export default function FinOpsPolicyHistory({
  policies,
  publishedVersion,
  canRollback,
  isRollingBack,
  onRollback,
}: Props) {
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
    if (await onRollback(targetVersion, changeSummary.trim())) {
      closeDialog();
    }
  };

  if (policies.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border-medium p-6 text-center text-sm text-text-secondary">
        {localize('com_ui_admin_finops_policy_history_empty')}
      </div>
    );
  }

  return (
    <>
      {!canRollback && (
        <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          {localize('com_ui_admin_finops_policy_rollback_draft_warning')}
        </p>
      )}
      <ol className="divide-y divide-border-light rounded-xl border border-border-light">
        {policies.map((policy) => (
          <li
            key={policy.version}
            className="grid grid-cols-[110px_minmax(0,1fr)_160px_auto] items-center gap-4 px-4 py-3"
          >
            <div>
              <div className="font-semibold text-text-primary">
                {localize('com_ui_admin_finops_policy_version', { version: policy.version })}
              </div>
              <div className="mt-0.5 text-[11px] text-text-secondary">
                {policy.status === 'published'
                  ? localize('com_ui_admin_finops_policy_current')
                  : localize('com_ui_admin_finops_policy_superseded')}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm text-text-primary">{policy.changeSummary}</div>
              <div className="mt-0.5 text-[11px] text-text-secondary">
                {new Date(policy.publishedAt).toLocaleString()} ·{' '}
                {policy.publishedBy.displayName ?? policy.publishedBy.id}
              </div>
            </div>
            <div className="text-right text-xs text-text-secondary">
              <div>
                {localize('com_ui_admin_finops_plus')}{' '}
                {policy.settings.tiers.plus.monthlyBudgetCAD == null
                  ? '—'
                  : formatCAD(policy.settings.tiers.plus.monthlyBudgetCAD)}
              </div>
              <div className="mt-1">
                {localize('com_ui_admin_finops_pro')}{' '}
                {policy.settings.tiers.pro.monthlyBudgetCAD == null
                  ? '—'
                  : formatCAD(policy.settings.tiers.pro.monthlyBudgetCAD)}
              </div>
            </div>
            {policy.version !== publishedVersion ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canRollback}
                onClick={() => setTargetVersion(policy.version)}
              >
                {localize('com_ui_admin_finops_policy_restore')}
              </Button>
            ) : (
              <span className="rounded-full bg-emerald-100 px-2 py-1 text-center text-[11px] font-medium text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">
                {localize('com_ui_admin_finops_policy_active')}
              </span>
            )}
          </li>
        ))}
      </ol>

      <OGDialog open={targetVersion != null} onOpenChange={(open) => !open && closeDialog()}>
        <OGDialogTemplate
          title={localize('com_ui_admin_finops_policy_rollback_title')}
          main={
            <div className="space-y-4">
              <p className="text-sm text-text-secondary">
                {localize('com_ui_admin_finops_policy_rollback_desc', {
                  version: targetVersion ?? '',
                })}
              </p>
              <label className="block text-sm font-medium text-text-primary">
                {localize('com_ui_admin_finops_policy_change_summary')}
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
            selectText: localize('com_ui_admin_finops_policy_restore_confirm'),
          }}
        />
      </OGDialog>
      {isRollingBack && (
        <p className="mt-2 text-sm text-text-secondary" role="status">
          {localize('com_ui_admin_finops_policy_rollback_progress')}
        </p>
      )}
    </>
  );
}
