import type {
  ProcessingTiming,
  ProcessingTimingSpan,
  ProcessingTimingStatus,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';

type Localize = (key: TranslationKeys, options?: Record<string, string | number>) => string;

const triggerKeys: Record<ProcessingTiming['mode'], Record<ProcessingTimingStatus, string>> = {
  response: {
    completed: 'com_ui_processing_time',
    interrupted: 'com_ui_processing_time_interrupted',
    failed: 'com_ui_processing_time_failed',
  },
  continuation: {
    completed: 'com_ui_processing_time_continuation',
    interrupted: 'com_ui_processing_time_continuation_interrupted',
    failed: 'com_ui_processing_time_continuation_failed',
  },
};

/** Storage keeps milliseconds; display uses ms, tenths of a second, or minutes and seconds. */
export function formatProcessingDuration(ms: number, locale: string, localize: Localize): string {
  if (ms < 1000) {
    const value = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(ms);
    return localize('com_ui_processing_time_ms', { 0: value });
  }
  if (ms < 60_000) {
    const value = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(Math.floor(ms / 100) / 10);
    return localize('com_ui_processing_time_seconds', { 0: value });
  }
  const totalSeconds = Math.floor(ms / 1000);
  const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  return localize('com_ui_processing_time_minutes', {
    0: integer.format(Math.floor(totalSeconds / 60)),
    1: integer.format(totalSeconds % 60),
  });
}

export function getProcessingTimeLabel(
  timing: ProcessingTiming,
  locale: string,
  localize: Localize,
): string {
  return localize(triggerKeys[timing.mode][timing.status], {
    0: formatProcessingDuration(timing.totalMs, locale, localize),
  });
}

export function getSpanName(span: ProcessingTimingSpan, localize: Localize): string {
  const category = localize(`com_ui_processing_time_category_${span.category}`);
  const stage = span.stage ? localize(`com_ui_processing_time_stage_${span.stage}`) : undefined;
  const parts = [category, stage, span.label].filter(Boolean);
  return parts.join(' · ');
}

/** Stage and label only; the waterfall shows the category as an icon beside it. */
export function getSpanShortName(span: ProcessingTimingSpan, localize: Localize): string {
  const stage = span.stage ? localize(`com_ui_processing_time_stage_${span.stage}`) : undefined;
  const parts = [stage, span.label].filter(Boolean);
  return parts.length > 0
    ? parts.join(' · ')
    : localize(`com_ui_processing_time_category_${span.category}`);
}
