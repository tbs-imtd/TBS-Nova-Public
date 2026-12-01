import { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, XIcon } from 'lucide-react';
import { useRecoilState } from 'recoil';
import { Button, cn } from '@librechat/client';
import {
  CONFIG_HTML_TEXT_TAGS,
  CONFIG_HTML_CLASS_ATTR,
  createConfigHtmlSanitizer,
} from '~/utils/configHtml';
import UsageLimitAdjustmentLink from '~/components/Nav/UsageLimitAdjustmentLink';
import { useGetBannerQuery } from '~/data-provider';
import useLowCreditsCheck from '~/hooks/useLowCreditsCheck';
import { useLocalize } from '~/hooks';
import store from '~/store';

const HIGH_USAGE_BANNER_ID = 'usage-warning-80';
const VERY_HIGH_USAGE_BANNER_ID = 'usage-warning-90';
const EXHAUSTED_USAGE_BANNER_ID = 'usage-warning-100';

const getMonthKey = (date = new Date()) => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

export const Banner = ({ onHeightChange }: { onHeightChange?: (height: number) => void }) => {
  const { data: banner } = useGetBannerQuery();
  const [hideBannerHint, setHideBannerHint] = useRecoilState<string[]>(store.hideBannerHint);
  const bannerRef = useRef<HTMLDivElement>(null);
  const localize = useLocalize();
  const { isLowCredits, isVeryLowCredits, usagePercentage } = useLowCreditsCheck();

  const monthKey = getMonthKey();
  const usageWarningId = `${HIGH_USAGE_BANNER_ID}-${monthKey}`;
  const usageVeryHighWarningId = `${VERY_HIGH_USAGE_BANNER_ID}-${monthKey}`;
  const usageExhaustedWarningId = `${EXHAUSTED_USAGE_BANNER_ID}-${monthKey}`;
  const isUsageExhausted = usagePercentage >= 100;
  const serverBannerId = banner?.bannerId ?? 'server-banner';
  const serverBannerDismissed =
    !!banner && !banner.persistable && hideBannerHint.includes(serverBannerId);

  const roundedUsagePercentage = useMemo(() => Math.round(usagePercentage), [usagePercentage]);
  const sanitize = useMemo(
    () =>
      createConfigHtmlSanitizer({
        allowedTags: CONFIG_HTML_TEXT_TAGS,
        allowedAttr: CONFIG_HTML_CLASS_ATTR,
      }),
    [],
  );

  // i18next interpolation requires an options object for {{0}} replacement.
  const usageMessage = useMemo(() => {
    if (isUsageExhausted) {
      return `${localize('com_ui_usage_warning_exhausted')} ${localize('com_ui_usage_resets_monthly')}`;
    }
    if (isVeryLowCredits) {
      return `${localize('com_ui_usage_warning_very_high', { 0: roundedUsagePercentage })} ${localize('com_ui_usage_resets_monthly')}`;
    }
    if (isLowCredits) {
      return `${localize('com_ui_usage_warning_high', { 0: roundedUsagePercentage })} ${localize('com_ui_usage_resets_monthly')}`;
    }
    return null;
  }, [isLowCredits, isVeryLowCredits, isUsageExhausted, localize, roundedUsagePercentage]);

  const usageBanner = useMemo(() => {
    if (!usageMessage) {
      return null;
    }

    const warningId = isVeryLowCredits ? usageVeryHighWarningId : usageWarningId;
    return {
      type: 'usage' as const,
      id: isUsageExhausted ? usageExhaustedWarningId : warningId,
      message: usageMessage,
      tone: isVeryLowCredits ? 'critical' : 'warning',
    };
  }, [
    isUsageExhausted,
    isVeryLowCredits,
    usageMessage,
    usageExhaustedWarningId,
    usageVeryHighWarningId,
    usageWarningId,
  ]);

  const usageDismissed = useMemo(
    () => (usageBanner ? hideBannerHint.includes(usageBanner.id) : false),
    [hideBannerHint, usageBanner],
  );

  const activeBanner = useMemo(() => {
    if (!serverBannerDismissed && banner) {
      return {
        type: 'server' as const,
        id: serverBannerId,
        message: banner.message,
        dismissible: !banner.persistable,
        tone: 'default' as const,
        html: true,
      };
    }

    if (usageBanner && !usageDismissed) {
      return {
        ...usageBanner,
        dismissible: true,
        html: false,
      };
    }

    return null;
  }, [banner, serverBannerDismissed, serverBannerId, usageBanner, usageDismissed]);

  const sanitizedBannerMessage = useMemo(() => {
    if (!activeBanner?.html || !activeBanner.message) {
      return '';
    }
    return sanitize(activeBanner.message);
  }, [activeBanner, sanitize]);

  useEffect(() => {
    if (onHeightChange && bannerRef.current) {
      onHeightChange(activeBanner ? bannerRef.current.offsetHeight : 0);
    }
  }, [activeBanner, onHeightChange]);

  const onClick = () => {
    if (!activeBanner || !activeBanner.dismissible) {
      return;
    }

    if (!hideBannerHint.includes(activeBanner.id)) {
      setHideBannerHint([...hideBannerHint, activeBanner.id]);
    }

    if (onHeightChange) {
      onHeightChange(0);
    }
  };

  if (!activeBanner) {
    return null;
  }

  return (
    <div
      ref={bannerRef}
      className={cn(
        'sticky top-0 z-20 flex items-center px-2 py-1 md:relative',
        activeBanner.tone === 'default' &&
          'bg-presentation text-text-primary dark:bg-gradient-to-r',
        activeBanner.tone === 'warning' && 'bg-amber-500 text-black',
        activeBanner.tone === 'critical' && 'bg-red-800 text-white',
      )}
    >
      {activeBanner.type === 'usage' && (
        <AlertTriangle className="ml-2 h-4 w-4 flex-shrink-0" aria-hidden="true" />
      )}
      {activeBanner.html ? (
        <div
          className={cn(
            'text-md w-full truncate text-center [&_a]:text-gc-navy [&_a]:underline [&_a]:hover:text-gc-navy-dark dark:[&_a]:text-gc-navy-light dark:[&_a]:hover:text-white',
            activeBanner.dismissible && 'px-4',
          )}
          dangerouslySetInnerHTML={{ __html: sanitizedBannerMessage }}
        ></div>
      ) : (
        <div
          className={cn('text-md w-full min-w-0 text-center', activeBanner.dismissible && 'px-4')}
          role="status"
          aria-atomic="true"
        >
          {activeBanner.message}{' '}
          {activeBanner.type === 'usage' && (
            <span className="block text-sm">
              {localize('com_ui_usage_reset_or_free_models')} <UsageLimitAdjustmentLink />
            </span>
          )}
        </div>
      )}
      {activeBanner.dismissible && (
        <Button
          size="icon"
          variant="ghost"
          aria-label={localize('com_ui_close')}
          className="size-8 shrink-0"
          onClick={onClick}
        >
          <XIcon
            className={cn(
              'mx-auto h-4 w-4',
              activeBanner.tone === 'default' ? 'text-text-primary' : 'text-inherit',
            )}
            aria-hidden="true"
          />
        </Button>
      )}
    </div>
  );
};
