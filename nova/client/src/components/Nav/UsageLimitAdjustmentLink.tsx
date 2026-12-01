import { useRef, useState } from 'react';
import { useGetUserBalance } from '~/data-provider';
import { useAuthContext } from '~/hooks/AuthContext';
import { useLocalize } from '~/hooks';
import UsageLimitAdjustmentDialog from './UsageLimitAdjustmentDialog';

export default function UsageLimitAdjustmentLink() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { data: balance } = useGetUserBalance({ enabled: open });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        className="rounded-sm font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        onClick={() => setOpen(true)}
      >
        {localize('com_ui_usage_limit_adjustment_action')}
      </button>
      {open && (
        <UsageLimitAdjustmentDialog
          open={open}
          onOpenChange={setOpen}
          canResetUsage={balance?.canResetUsage !== false}
          canUpgradeToPro={user?.accountType === 'Plus'}
          usageResetCount={balance?.usageResetCount ?? 0}
          usageResetLimit={balance?.usageResetLimit ?? 1}
          triggerRef={triggerRef}
        />
      )}
    </>
  );
}
