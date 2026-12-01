import { useEffect, useState } from 'react';
import { ArrowUp, RotateCcw } from 'lucide-react';
import {
  Button,
  Checkbox,
  Label,
  OGDialog,
  OGDialogContent,
  OGDialogDescription,
  OGDialogHeader,
  OGDialogTitle,
  Spinner,
  Textarea,
  useToastContext,
} from '@librechat/client';
import type { FormEvent, RefObject } from 'react';
import { useApplyUsageLimitAdjustmentMutation, useGetUsageBreakdownQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import UsageCostInsights from './UsageCostInsights';

type UsageLimitAdjustmentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canResetUsage: boolean;
  canUpgradeToPro: boolean;
  usageResetCount: number;
  usageResetLimit: number;
  triggerRef: RefObject<HTMLButtonElement | null>;
};

export default function UsageLimitAdjustmentDialog({
  open,
  onOpenChange,
  canResetUsage,
  canUpgradeToPro,
  usageResetCount,
  usageResetLimit,
  triggerRef,
}: UsageLimitAdjustmentDialogProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const adjustmentMutation = useApplyUsageLimitAdjustmentMutation();
  const usageBreakdownQuery = useGetUsageBreakdownQuery({ enabled: open });
  const [resetUsage, setResetUsage] = useState(false);
  const [upgradeToPro, setUpgradeToPro] = useState(false);
  const [justification, setJustification] = useState('');
  const [submitError, setSubmitError] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    setResetUsage(false);
    setUpgradeToPro(false);
    setJustification('');
    setSubmitError(false);
  }, [open]);

  useEffect(() => {
    if (!canResetUsage) {
      setResetUsage(false);
    }
  }, [canResetUsage]);

  useEffect(() => {
    if (!canUpgradeToPro) {
      setUpgradeToPro(false);
    }
  }, [canUpgradeToPro]);

  const hasAction = resetUsage || upgradeToPro;
  const canSubmit = hasAction && justification.trim().length > 0 && !adjustmentMutation.isLoading;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    setSubmitError(false);
    try {
      await adjustmentMutation.mutateAsync({
        resetUsage,
        upgradeToPro,
        justification: justification.trim(),
      });
      onOpenChange(false);
      showToast({
        message: localize('com_ui_usage_limit_adjustment_success'),
        status: 'success',
      });
    } catch {
      setSubmitError(true);
    }
  };

  return (
    <OGDialog open={open} onOpenChange={onOpenChange} triggerRef={triggerRef}>
      <OGDialogContent className="max-h-[90vh] w-11/12 max-w-2xl overflow-y-auto">
        <OGDialogHeader>
          <OGDialogTitle>{localize('com_ui_usage_limit_adjustment_title')}</OGDialogTitle>
          <OGDialogDescription className="text-sm text-text-secondary">
            {localize('com_ui_usage_limit_adjustment_description')}
          </OGDialogDescription>
        </OGDialogHeader>
        <UsageCostInsights
          breakdown={usageBreakdownQuery.data}
          isLoading={usageBreakdownQuery.isLoading || usageBreakdownQuery.isFetching}
          isError={usageBreakdownQuery.isError}
        />
        <form onSubmit={handleSubmit} className="space-y-5">
          <fieldset className="space-y-3 rounded-xl border border-gc-navy/20 bg-gc-navy/5 p-4 dark:border-gc-navy-light/25 dark:bg-gc-navy-light/10">
            <legend className="px-1 text-base font-semibold text-text-primary">
              {localize('com_ui_usage_limit_adjustment_options')}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div
                className={cn(
                  'relative min-h-36 overflow-hidden rounded-xl border transition-colors',
                  {
                    'bg-surface-secondary/70 border-border-light': !canResetUsage,
                    'border-gc-navy bg-gc-navy/10 ring-1 ring-gc-navy/20 dark:border-gc-navy-light dark:bg-gc-navy-light/15 dark:ring-gc-navy-light/25':
                      canResetUsage && resetUsage,
                    'border-border-light bg-surface-primary hover:border-gc-navy/50 hover:bg-gc-navy/5 dark:hover:border-gc-navy-light/50 dark:hover:bg-gc-navy-light/10':
                      canResetUsage && !resetUsage,
                  },
                )}
                aria-disabled={!canResetUsage}
              >
                <Checkbox
                  id="usage-limit-reset"
                  checked={resetUsage}
                  onCheckedChange={(checked) => setResetUsage(checked === true)}
                  disabled={!canResetUsage}
                  aria-labelledby="usage-limit-reset-label"
                  aria-describedby="usage-limit-reset-description usage-limit-reset-status"
                  className="absolute right-4 top-4 z-10"
                />
                <Label
                  htmlFor="usage-limit-reset"
                  className={cn(
                    'flex min-h-36 flex-col gap-3 p-4 pr-12',
                    canResetUsage ? 'cursor-pointer' : 'cursor-not-allowed',
                  )}
                >
                  <span className="flex size-9 items-center justify-center rounded-lg bg-gc-navy/10 text-gc-navy dark:bg-gc-navy-light/15 dark:text-gc-navy-light">
                    <RotateCcw className="size-4.5" aria-hidden="true" />
                  </span>
                  <span className="block">
                    <span
                      id="usage-limit-reset-label"
                      className="block text-[15px] font-semibold text-text-primary"
                    >
                      {localize('com_ui_usage_limit_reset')}
                    </span>
                    <span
                      id="usage-limit-reset-description"
                      className="mt-1 block text-xs font-normal leading-5 text-text-secondary"
                    >
                      {canResetUsage
                        ? localize('com_ui_usage_limit_reset_description')
                        : localize('com_ui_usage_limit_reset_unavailable')}
                    </span>
                  </span>
                  <span
                    id="usage-limit-reset-status"
                    className="mt-auto w-fit rounded-full border border-border-light bg-surface-primary px-2 py-0.5 text-[11px] font-medium text-text-secondary"
                  >
                    {localize('com_ui_usage_limit_reset_status', {
                      count: usageResetCount,
                      limit: usageResetLimit,
                    })}
                  </span>
                </Label>
              </div>

              <div
                className={cn(
                  'relative min-h-36 overflow-hidden rounded-xl border transition-colors',
                  {
                    'bg-surface-secondary/70 border-border-light': !canUpgradeToPro,
                    'border-gc-navy bg-gc-navy/10 ring-1 ring-gc-navy/20 dark:border-gc-navy-light dark:bg-gc-navy-light/15 dark:ring-gc-navy-light/25':
                      canUpgradeToPro && upgradeToPro,
                    'border-border-light bg-surface-primary hover:border-gc-navy/50 hover:bg-gc-navy/5 dark:hover:border-gc-navy-light/50 dark:hover:bg-gc-navy-light/10':
                      canUpgradeToPro && !upgradeToPro,
                  },
                )}
                aria-disabled={!canUpgradeToPro}
              >
                <Checkbox
                  id="usage-limit-upgrade"
                  checked={upgradeToPro}
                  onCheckedChange={(checked) => setUpgradeToPro(checked === true)}
                  disabled={!canUpgradeToPro}
                  aria-labelledby="usage-limit-upgrade-label"
                  aria-describedby="usage-limit-upgrade-description usage-limit-upgrade-status"
                  className="absolute right-4 top-4 z-10"
                />
                <Label
                  htmlFor="usage-limit-upgrade"
                  className={cn(
                    'flex min-h-36 flex-col gap-3 p-4 pr-12',
                    canUpgradeToPro ? 'cursor-pointer' : 'cursor-not-allowed',
                  )}
                >
                  <span className="flex size-9 items-center justify-center rounded-lg bg-gc-navy/10 text-gc-navy dark:bg-gc-navy-light/15 dark:text-gc-navy-light">
                    <ArrowUp className="size-4.5" aria-hidden="true" />
                  </span>
                  <span className="block">
                    <span
                      id="usage-limit-upgrade-label"
                      className="block text-[15px] font-semibold text-text-primary"
                    >
                      {localize('com_ui_usage_limit_upgrade')}
                    </span>
                    <span
                      id="usage-limit-upgrade-description"
                      className="mt-1 block text-xs font-normal leading-5 text-text-secondary"
                    >
                      {canUpgradeToPro
                        ? localize('com_ui_usage_limit_upgrade_description')
                        : localize('com_ui_usage_limit_upgrade_active_description')}
                    </span>
                  </span>
                  <span
                    id="usage-limit-upgrade-status"
                    className={cn(
                      'mt-auto w-fit rounded-full border px-2 py-0.5 text-[11px] font-medium',
                      canUpgradeToPro
                        ? 'border-gc-navy/20 bg-gc-navy/5 text-gc-navy dark:border-gc-navy-light/30 dark:bg-gc-navy-light/10 dark:text-gc-navy-light'
                        : 'border-border-light bg-surface-primary text-text-secondary',
                    )}
                  >
                    {canUpgradeToPro
                      ? localize('com_ui_usage_limit_upgrade_status')
                      : localize('com_ui_usage_limit_upgrade_active_status')}
                  </span>
                </Label>
              </div>
            </div>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor="usage-limit-justification">
              {localize('com_ui_usage_limit_justification')}{' '}
              <span aria-hidden="true" className="text-text-secondary">
                *
              </span>
              <span className="sr-only">{localize('com_ui_field_required')}</span>
            </Label>
            <Textarea
              id="usage-limit-justification"
              value={justification}
              onChange={(event) => setJustification(event.target.value)}
              maxLength={2000}
              rows={4}
              required
              aria-required="true"
              placeholder={localize('com_ui_usage_limit_justification_placeholder')}
              className="w-full resize-y"
            />
          </div>
          {submitError && (
            <p role="alert" className="text-sm text-text-destructive">
              {localize('com_ui_usage_limit_adjustment_error')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={adjustmentMutation.isLoading}
              onClick={() => onOpenChange(false)}
            >
              {localize('com_ui_cancel')}
            </Button>
            <Button
              type="submit"
              variant="submit"
              disabled={!canSubmit}
              aria-busy={adjustmentMutation.isLoading}
            >
              {adjustmentMutation.isLoading ? (
                <Spinner className="h-4 w-4" />
              ) : (
                localize('com_ui_usage_limit_apply')
              )}
            </Button>
          </div>
        </form>
      </OGDialogContent>
    </OGDialog>
  );
}
