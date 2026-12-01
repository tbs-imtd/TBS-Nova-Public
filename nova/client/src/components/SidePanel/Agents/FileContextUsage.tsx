import { memo, useId } from 'react';
import i18n from 'i18next';
import { TriangleAlert } from 'lucide-react';
import { useLocalize } from '~/hooks';

/** Share of the limit at which the author is told the context is nearly full. */
const NEAR_LIMIT_RATIO = 0.8;

interface FileContextUsageProps {
  usedTokens: number;
  tokenLimit: number;
  /** Some files predate stored counts, so the real total may be higher than shown. */
  hasUnmeasured: boolean;
}

/**
 * Meter for how much of an agent's File Context token limit its documents use.
 * State is carried by text and an icon as well as the bar, never by colour alone. The remaining
 * or over-limit line is a polite live region so uploads and removals are announced; the
 * used/limit summary is read on demand through the meter's value text.
 */
function FileContextUsage({ usedTokens, tokenLimit, hasUnmeasured }: FileContextUsageProps) {
  const localize = useLocalize();
  const labelId = useId();
  const ratio = tokenLimit > 0 ? usedTokens / tokenLimit : 0;
  const percent = Math.round(ratio * 100);
  const isOverLimit = usedTokens > tokenLimit;
  const isNearLimit = !isOverLimit && ratio >= NEAR_LIMIT_RATIO;
  const summary = localize('com_agents_file_context_usage', {
    0: usedTokens.toLocaleString(i18n.language),
    1: tokenLimit.toLocaleString(i18n.language),
    2: percent,
  });

  let detail = localize('com_agents_file_context_remaining', {
    0: Math.max(tokenLimit - usedTokens, 0).toLocaleString(i18n.language),
  });
  if (isOverLimit) {
    detail = localize('com_agents_file_context_over_limit');
  } else if (isNearLimit) {
    detail = localize('com_agents_file_context_near_limit', {
      0: (tokenLimit - usedTokens).toLocaleString(i18n.language),
    });
  }

  return (
    <div
      data-testid="file-context-usage"
      className="space-y-1.5 rounded-xl border border-border-light bg-surface-primary p-2.5"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span id={labelId} className="text-xs font-semibold text-text-primary">
          {localize('com_agents_file_context_usage_label')}
        </span>
        <span className="text-xs text-text-secondary">{summary}</span>
      </div>
      <div
        role="meter"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={tokenLimit}
        aria-valuenow={Math.min(usedTokens, tokenLimit)}
        aria-valuetext={summary}
        className="h-2 w-full overflow-hidden rounded-full bg-surface-tertiary"
      >
        {usedTokens > 0 ? (
          <div
            className="h-full rounded-full bg-text-primary transition-all duration-300 motion-reduce:transition-none"
            style={{ width: `${Math.min(percent, 100)}%` }}
          />
        ) : null}
      </div>
      <div role="status" aria-live="polite" className="space-y-1 text-xs text-text-secondary">
        <p
          className={
            isOverLimit || isNearLimit
              ? 'flex items-start gap-1.5 font-semibold text-text-primary'
              : undefined
          }
        >
          {isOverLimit || isNearLimit ? (
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : null}
          <span>{detail}</span>
        </p>
        {hasUnmeasured ? <p>{localize('com_agents_file_context_usage_partial')}</p> : null}
      </div>
    </div>
  );
}

export default memo(FileContextUsage);
