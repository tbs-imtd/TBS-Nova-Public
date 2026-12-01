import { memo } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { TMessage } from 'librechat-data-provider';
import { guardrailApprovalCount } from '~/utils/guardrailReview';
import { useLocalize } from '~/hooks';

/**
 * Persistent, non-blocking note on a submitted request whose flagged hits AI review approved.
 * Worded per hit, not per turn, so it never contradicts a later hit in the same turn that was
 * upheld. Static text: the live approval is announced once by the stream handler, so mounting
 * from history announces nothing. It is not focusable and offers no action. Shows nothing for
 * unreviewed or malformed metadata, and never the reviewed content, model or reasoning.
 */
function GuardrailReviewCaption({ metadata }: { metadata?: TMessage['metadata'] }) {
  const localize = useLocalize();
  const count = guardrailApprovalCount({ metadata });
  if (count === 0) {
    return null;
  }
  return (
    <p
      data-testid="guardrail-review-caption"
      className="flex items-center gap-1.5 text-sm text-text-primary"
    >
      <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
      <span>
        {count === 1
          ? localize('com_ui_guardrail_review_approved')
          : localize('com_ui_guardrail_review_approved_count', { 0: String(count) })}
      </span>
    </p>
  );
}

export default memo(GuardrailReviewCaption);
