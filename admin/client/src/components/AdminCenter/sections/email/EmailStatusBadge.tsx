import type { TAdminEmailStatus } from 'librechat-data-provider';
import { statusBadgeClassNames, statusLabelKeys } from './utils';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Status is always spelled out; colour only reinforces the label. */
export default function EmailStatusBadge({ status }: { status: TAdminEmailStatus }) {
  const localize = useLocalize();
  return (
    <span
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold',
        statusBadgeClassNames[status],
      )}
    >
      {localize(statusLabelKeys[status])}
    </span>
  );
}
