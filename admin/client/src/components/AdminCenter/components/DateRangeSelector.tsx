import { useState, useRef, useEffect, useId } from 'react';
import {
  startOfDay,
  endOfDay,
  subDays,
  startOfMonth,
  endOfMonth,
  subMonths,
  startOfWeek,
  startOfYear,
  format,
  isValid,
  parseISO,
} from 'date-fns';
import { Calendar, ChevronDown, X } from 'lucide-react';
import { useRecoilValue } from 'recoil';
import { Button } from '@librechat/client';
import {
  MAX_DATE_RANGE_DAYS,
  getInclusiveDateRangeDayCount,
  isDateRangeWithinLimit,
} from './adminOverviewDateUtils';
import { useLocalize } from '~/hooks';
import store from '~/store';
import { cn } from '~/utils';

export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | 'last7days'
  | 'last30days'
  | 'last60days'
  | 'last90days'
  | 'last180days'
  | 'thisMonth'
  | 'lastMonth'
  | 'thisWeek'
  | 'yearToDate'
  | 'custom';

export type DateRange = {
  startDate: Date;
  endDate: Date;
  preset: DateRangePreset;
};

type DateRangeSelectorProps = {
  value: DateRangePreset;
  onChange: (range: DateRange) => void;
  customStartDate?: Date;
  customEndDate?: Date;
  /** The current calendar date in the report's time zone, when it differs from the browser's. */
  today?: string;
};

export function getDateRange(
  preset: DateRangePreset,
  customStart?: Date,
  customEnd?: Date,
  referenceDate = new Date(),
): DateRange {
  const now = referenceDate;
  const today = startOfDay(now);
  const todayEnd = endOfDay(now);

  switch (preset) {
    case 'today':
      return { startDate: today, endDate: todayEnd, preset };
    case 'yesterday': {
      const yesterday = subDays(today, 1);
      return { startDate: yesterday, endDate: endOfDay(yesterday), preset };
    }
    case 'last7days':
      return { startDate: subDays(today, 6), endDate: todayEnd, preset };
    case 'last30days':
      return { startDate: subDays(today, 29), endDate: todayEnd, preset };
    case 'last60days':
      return { startDate: subDays(today, 59), endDate: todayEnd, preset };
    case 'last90days':
      return { startDate: subDays(today, 89), endDate: todayEnd, preset };
    case 'last180days':
      return { startDate: subDays(today, 179), endDate: todayEnd, preset };
    case 'thisMonth':
      return { startDate: startOfMonth(now), endDate: todayEnd, preset };
    case 'lastMonth': {
      const lastMonth = subMonths(now, 1);
      return { startDate: startOfMonth(lastMonth), endDate: endOfMonth(lastMonth), preset };
    }
    case 'thisWeek':
      return { startDate: startOfWeek(now, { weekStartsOn: 1 }), endDate: todayEnd, preset };
    case 'yearToDate': {
      const yearStart = startOfYear(now);
      const startDate =
        getInclusiveDateRangeDayCount(yearStart, today) > MAX_DATE_RANGE_DAYS
          ? subDays(today, MAX_DATE_RANGE_DAYS - 1)
          : yearStart;
      return { startDate, endDate: todayEnd, preset };
    }
    case 'custom':
      if (customStart && customEnd) {
        return { startDate: startOfDay(customStart), endDate: endOfDay(customEnd), preset };
      }
      return { startDate: subDays(today, 29), endDate: todayEnd, preset: 'last30days' };
    default:
      return { startDate: subDays(today, 6), endDate: todayEnd, preset: 'last7days' };
  }
}

export function formatDateRangeLabel(range: DateRange, locale: string): string {
  const formatter = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${formatter.format(range.startDate)} - ${formatter.format(range.endDate)}`;
}

export default function DateRangeSelector({
  value,
  onChange,
  customStartDate,
  customEndDate,
  today,
}: DateRangeSelectorProps) {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const [isOpen, setIsOpen] = useState(false);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [tempStartDate, setTempStartDate] = useState<string>('');
  const [tempEndDate, setTempEndDate] = useState<string>('');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const customOptionRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const todayKey = today ?? format(new Date(), 'yyyy-MM-dd');

  function closePicker() {
    setIsOpen(false);
    setShowCustomPicker(false);
    triggerRef.current?.focus();
  }

  function backToPresets() {
    setShowCustomPicker(false);
    // The preset button mounts after the custom form is removed.
    requestAnimationFrame(() => customOptionRef.current?.focus());
  }

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setShowCustomPicker(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (showCustomPicker) {
      startRef.current?.focus();
    }
  }, [showCustomPicker]);

  const presetOptions = [
    { value: 'today', label: localize('com_ui_admin_date_today') },
    { value: 'yesterday', label: localize('com_ui_admin_date_yesterday') },
    { value: 'thisWeek', label: localize('com_ui_admin_date_this_week') },
    { value: 'last7days', label: localize('com_ui_admin_date_last_7_days') },
    { value: 'last30days', label: localize('com_ui_admin_date_last_30_days') },
    { value: 'last60days', label: localize('com_ui_admin_date_last_60_days') },
    { value: 'last90days', label: localize('com_ui_admin_date_last_90_days') },
    { value: 'last180days', label: localize('com_ui_admin_date_last_180_days') },
    { value: 'thisMonth', label: localize('com_ui_admin_date_this_month') },
    { value: 'lastMonth', label: localize('com_ui_admin_date_last_month') },
    { value: 'yearToDate', label: localize('com_ui_admin_date_year_to_date') },
    { value: 'custom', label: localize('com_ui_admin_date_custom_range') },
  ] as const;

  const handlePresetSelect = (preset: DateRangePreset) => {
    if (preset === 'custom') {
      // Set the dates with the form's first render so the live region and fields never
      // start in an error state that a screen reader would announce before any input.
      const now = parseISO(todayKey);
      setTempStartDate(format(customStartDate ?? subDays(now, 29), 'yyyy-MM-dd'));
      setTempEndDate(format(customEndDate ?? now, 'yyyy-MM-dd'));
      setShowCustomPicker(true);
    } else {
      const range = getDateRange(preset, undefined, undefined, parseISO(todayKey));
      onChange(range);
      closePicker();
    }
  };

  const handleApplyCustomRange = () => {
    const start = parseISO(tempStartDate);
    const end = parseISO(tempEndDate);

    if (isDateRangeWithinLimit(start, end) && tempEndDate <= todayKey) {
      const range: DateRange = {
        startDate: startOfDay(start),
        endDate: endOfDay(end),
        preset: 'custom',
      };
      onChange(range);
      closePicker();
    }
  };

  const handleQuickDays = (days: number) => {
    const now = parseISO(todayKey);
    setTempStartDate(format(subDays(now, days - 1), 'yyyy-MM-dd'));
    setTempEndDate(format(now, 'yyyy-MM-dd'));
  };

  const currentRange = getDateRange(value, customStartDate, customEndDate, parseISO(todayKey));
  const currentLabel =
    presetOptions.find((o) => o.value === value)?.label ||
    localize('com_ui_admin_date_custom_range');
  const displayLabel =
    value === 'custom' ? formatDateRangeLabel(currentRange, lang || 'en') : currentLabel;
  const parsedTempStartDate = parseISO(tempStartDate);
  const parsedTempEndDate = parseISO(tempEndDate);
  const tempRangeDayCount =
    isValid(parsedTempStartDate) && isValid(parsedTempEndDate)
      ? getInclusiveDateRangeDayCount(parsedTempStartDate, parsedTempEndDate)
      : 0;
  const isTempRangeValid =
    isDateRangeWithinLimit(parsedTempStartDate, parsedTempEndDate) && tempEndDate <= todayKey;
  const hasTempRange = Boolean(tempStartDate && tempEndDate);
  const isTempRangeInvalid = !isTempRangeValid;
  const rangeStatusId = `${id}-range-status`;
  let rangeStatus = localize('com_ui_admin_date_invalid_range');
  if (isTempRangeValid) {
    rangeStatus = localize('com_ui_admin_date_days_selected', { count: tempRangeDayCount });
  } else if (
    hasTempRange &&
    isValid(parsedTempStartDate) &&
    isValid(parsedTempEndDate) &&
    parsedTempStartDate <= parsedTempEndDate &&
    tempEndDate <= todayKey &&
    tempRangeDayCount > MAX_DATE_RANGE_DAYS
  ) {
    rangeStatus = localize('com_ui_admin_date_max_range', { count: MAX_DATE_RANGE_DAYS });
  }
  const earliestStartDate =
    isValid(parsedTempEndDate) && tempEndDate
      ? format(subDays(parsedTempEndDate, MAX_DATE_RANGE_DAYS - 1), 'yyyy-MM-dd')
      : format(subDays(parseISO(todayKey), MAX_DATE_RANGE_DAYS - 1), 'yyyy-MM-dd');

  return (
    <div
      ref={dropdownRef}
      className={cn('relative min-w-0 max-w-full', isOpen && 'w-full sm:w-auto')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return;
        event.stopPropagation();
        closePicker();
      }}
    >
      {/* Trigger Button */}
      <button
        type="button"
        ref={triggerRef}
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${id}-picker` : undefined}
        onClick={() => (isOpen ? closePicker() : setIsOpen(true))}
        className={cn(
          'flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors',
          'border-border-light bg-surface-primary text-text-primary',
          'hover:bg-surface-hover focus:outline-none focus:ring-2 focus:ring-border-heavy',
          isOpen && 'ring-2 ring-border-heavy',
        )}
      >
        <Calendar className="h-4 w-4 text-text-secondary" />
        <span className="min-w-[100px] text-left">{displayLabel}</span>
        <ChevronDown
          className={cn('h-4 w-4 text-text-secondary transition-transform', isOpen && 'rotate-180')}
        />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div
          id={`${id}-picker`}
          className={cn(
            'z-50 mt-1 max-w-full rounded-lg border border-border-light bg-surface-primary shadow-lg sm:absolute sm:right-0 sm:top-full sm:max-w-none',
            showCustomPicker ? 'w-80' : 'w-48',
          )}
        >
          {!showCustomPicker ? (
            /* Preset Options */
            <div className="max-h-80 overflow-y-auto py-1">
              {presetOptions.map((option) => (
                <button
                  key={option.value}
                  ref={option.value === 'custom' ? customOptionRef : undefined}
                  type="button"
                  onClick={() => handlePresetSelect(option.value)}
                  className={cn(
                    'flex w-full items-center px-3 py-2 text-left text-sm transition-colors',
                    'hover:bg-surface-hover',
                    value === option.value && 'bg-surface-secondary font-medium text-text-primary',
                    value !== option.value && 'text-text-secondary',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : (
            /* Custom Date Picker */
            <div className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-semibold text-text-primary">
                  {localize('com_ui_admin_date_custom_range')}
                </p>
                <button
                  type="button"
                  aria-label={localize('com_ui_close')}
                  onClick={backToPresets}
                  className="rounded p-1 text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Quick Select Buttons */}
              <div className="mb-3 flex flex-wrap gap-1">
                {[45, 60, 90, 120, 180, 365].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => handleQuickDays(days)}
                    className="rounded-md bg-surface-secondary px-2 py-1 text-xs text-text-secondary transition-colors hover:bg-surface-tertiary hover:text-text-primary"
                  >
                    {localize('com_ui_admin_date_days_short', { count: days })}
                  </button>
                ))}
              </div>

              {/* Date Inputs */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor={`${id}-start`}
                    className="mb-1 block text-xs font-medium text-text-secondary"
                  >
                    {localize('com_ui_admin_date_start')}
                  </label>
                  <input
                    id={`${id}-start`}
                    ref={startRef}
                    type="date"
                    value={tempStartDate}
                    onChange={(e) => setTempStartDate(e.target.value)}
                    min={earliestStartDate}
                    max={tempEndDate && tempEndDate < todayKey ? tempEndDate : todayKey}
                    aria-invalid={
                      !tempStartDate || (hasTempRange && isTempRangeInvalid) || undefined
                    }
                    aria-describedby={rangeStatusId}
                    className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus:border-border-heavy focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${id}-end`}
                    className="mb-1 block text-xs font-medium text-text-secondary"
                  >
                    {localize('com_ui_admin_date_end')}
                  </label>
                  <input
                    id={`${id}-end`}
                    type="date"
                    value={tempEndDate}
                    onChange={(e) => setTempEndDate(e.target.value)}
                    min={tempStartDate}
                    max={todayKey}
                    aria-invalid={!tempEndDate || (hasTempRange && isTempRangeInvalid) || undefined}
                    aria-describedby={rangeStatusId}
                    className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus:border-border-heavy focus:outline-none"
                  />
                </div>
              </div>

              {/* The live region stays mounted so range changes and errors are announced; both
                  fields reference it, so the reason Apply is unavailable is read with them. */}
              <p
                id={rangeStatusId}
                role="status"
                aria-atomic="true"
                className={cn(
                  'mt-3 rounded-lg bg-surface-secondary p-2 text-center text-xs',
                  isTempRangeInvalid
                    ? 'border border-border-heavy font-medium text-text-primary'
                    : 'text-text-secondary',
                )}
              >
                {rangeStatus}
              </p>

              {/* Apply Button */}
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={backToPresets}>
                  {localize('com_ui_cancel')}
                </Button>
                <Button
                  variant="submit"
                  size="sm"
                  onClick={handleApplyCustomRange}
                  disabled={!isTempRangeValid}
                  aria-describedby={isTempRangeInvalid ? rangeStatusId : undefined}
                >
                  {localize('com_ui_apply')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
