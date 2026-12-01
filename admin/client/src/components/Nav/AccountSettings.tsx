import { memo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import * as Menu from '@ariakit/react/menu';
import {
  BookOpen,
  ChevronRight,
  FileText,
  GraduationCap,
  HelpCircle,
  LogOut,
  MessageSquare,
  Shield,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SystemRoles } from 'librechat-data-provider';
import { Avatar, DropdownMenuSeparator, GearIcon } from '@librechat/client';
import { useRecoilValue } from 'recoil';
import { MyFilesModal } from '~/components/Chat/Input/Files/MyFilesModal';
import { useGetStartupConfig, useGetUserBalance } from '~/data-provider';
import { useAuthContext } from '~/hooks/AuthContext';
import { useLocalize } from '~/hooks';
import store from '~/store';
import { cn, formatCredits } from '~/utils';
import Settings from './Settings';

function getUsagePercentage({
  quota,
  usage,
  usagePercentage,
}: {
  quota: number;
  usage: number;
  usagePercentage?: number;
}) {
  if (typeof usagePercentage === 'number') {
    return usagePercentage;
  }

  if (quota > 0) {
    return (usage / quota) * 100;
  }

  return 0;
}

function getProgressClass(safePercent: number) {
  if (safePercent >= 90) {
    return 'bg-red-500';
  }

  if (safePercent >= 80) {
    return 'bg-amber-500';
  }

  return 'bg-green-500';
}

type AccountSettingsVariant = 'full' | 'icon';

function AccountSettings({
  isCompactHeight = false,
  variant = 'full',
}: {
  isCompactHeight?: boolean;
  variant?: AccountSettingsVariant;
}) {
  const localize = useLocalize();
  const { user, isAuthenticated, logout } = useAuthContext();
  const navigate = useNavigate();
  const startupConfigQuery = useGetStartupConfig(
    { refetchOnMount: 'always' },
    { bypassQueryGate: true },
  );
  const startupConfig = startupConfigQuery.data;
  const langcode = useRecoilValue(store.lang);
  const balanceEnabled = startupConfig?.balance?.enabled === true;
  const isUsageConfigPending =
    isAuthenticated &&
    startupConfig?.balance == null &&
    !startupConfigQuery.isError &&
    (startupConfigQuery.isLoading || startupConfigQuery.isFetching || startupConfig == null);
  const balanceQuery = useGetUserBalance({
    enabled: !!isAuthenticated && balanceEnabled,
  });
  const [showSettings, setShowSettings] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const accountSettingsButtonRef = useRef<HTMLButtonElement>(null);
  const helpMenu = Menu.useMenuStore({
    focusLoop: true,
    placement: 'right-start',
    showTimeout: 100,
  });
  const hasBalanceData = balanceQuery.data != null;
  const showUsageSummary =
    !!isAuthenticated &&
    (isUsageConfigPending ||
      (balanceEnabled && (balanceQuery.isLoading || balanceQuery.isFetching || hasBalanceData)));
  const showUsageLoading =
    !hasBalanceData &&
    (isUsageConfigPending ||
      balanceQuery.isLoading ||
      balanceQuery.isFetching ||
      (balanceEnabled && !balanceQuery.isError));
  const usage = Number(balanceQuery.data?.usage ?? 0);
  const quota = Number(balanceQuery.data?.quota ?? 0);
  const remaining = Number(balanceQuery.data?.remaining ?? Math.max(0, quota - usage));
  const usagePercentage = getUsagePercentage({
    quota,
    usage,
    usagePercentage: balanceQuery.data?.usagePercentage,
  });
  const safePercent = Math.min(100, Math.max(0, usagePercentage));
  const usageCredits = formatCredits(usage);
  const quotaCredits = formatCredits(quota);
  const remainingCredits = formatCredits(remaining);
  const progressClass = getProgressClass(safePercent);
  const accountLabel = user?.accountType ?? localize('com_ui_usage_plan_default');
  const creditsLabel = localize('com_ui_usage_credits');
  const isFrench = langcode?.toLowerCase().startsWith('fr') === true;
  const feedbackLinks = startupConfig as
    | { feedbackFormURL?: string; feedbackFormURLEn?: string; feedbackFormURLFr?: string }
    | undefined;
  const feedbackFormUrlEn = (feedbackLinks?.feedbackFormURLEn ?? '').trim();
  const feedbackFormUrlFr = (feedbackLinks?.feedbackFormURLFr ?? '').trim();
  const feedbackFormUrlFallback = (feedbackLinks?.feedbackFormURL ?? '').trim();
  const feedbackFormUrl =
    (isFrench ? feedbackFormUrlFr : feedbackFormUrlEn) || feedbackFormUrlFallback;
  const showAccountDetails = variant === 'full';
  const avatarSize = variant === 'icon' || isCompactHeight ? 28 : 32;

  return (
    <Menu.MenuProvider>
      <Menu.MenuButton
        ref={accountSettingsButtonRef}
        aria-label={localize('com_nav_account_settings')}
        data-testid="nav-user"
        data-tour="account-menu"
        className={cn(
          'flex items-center rounded-xl text-sm transition-all duration-200 ease-in-out hover:bg-surface-hover aria-[expanded=true]:bg-surface-hover',
          variant === 'icon'
            ? 'h-9 w-9 justify-center p-0'
            : 'h-auto w-full justify-start gap-3 px-3',
          variant === 'full' && (isCompactHeight ? 'py-1.5' : 'py-2.5'),
        )}
      >
        <div
          className={cn(
            'flex-shrink-0',
            variant === 'icon' || isCompactHeight ? 'h-7 w-7' : 'h-8 w-8',
          )}
        >
          <div className="relative flex">
            <Avatar user={user} size={avatarSize} />
          </div>
        </div>
        {showAccountDetails && (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="truncate font-medium text-text-primary">
              {user?.name ?? user?.username ?? localize('com_nav_user')}
            </span>
            {user?.accountType && (
              <span className="shrink-0 rounded-md bg-surface-tertiary px-1.5 py-0.5 text-xs font-medium text-text-secondary">
                {user.accountType}
              </span>
            )}
          </div>
        )}
      </Menu.MenuButton>
      <Menu.Menu
        portal={variant === 'icon'}
        className="account-settings-popover popover-ui z-[125] w-[305px] rounded-lg md:w-[244px]"
        style={{
          transformOrigin: 'bottom',
          translate: '0px',
        }}
      >
        <div className="text-token-text-secondary ml-3 mr-2 py-2 text-sm" role="note">
          {user?.email ?? localize('com_nav_user')}
        </div>
        <DropdownMenuSeparator />
        {showUsageSummary && (
          <>
            <div className="text-token-text-secondary ml-3 mr-2 py-2 text-sm" role="note">
              {showUsageLoading ? (
                <div className="text-xs text-text-secondary">
                  {localize('com_ui_usage_loading')}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs text-text-secondary">
                    <span>{localize('com_ui_usage_monthly')}</span>
                    <span className="text-text-primary">
                      {Math.round(safePercent)}% {localize('com_ui_usage_used')}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-medium text-text-primary">{usageCredits}</span>
                    <span className="text-xs text-text-secondary">
                      / {quotaCredits} {creditsLabel}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-surface-tertiary">
                    <div
                      className={`h-1.5 rounded-full ${progressClass}`}
                      style={{ width: `${safePercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-text-secondary">
                    <span>
                      {localize('com_ui_usage_remaining')}: {remainingCredits} {creditsLabel}
                    </span>
                    <span className="text-text-primary">{accountLabel}</span>
                  </div>
                </div>
              )}
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        <Menu.MenuItem onClick={() => setShowFiles(true)} className="select-item text-sm">
          <FileText className="icon-md" aria-hidden="true" />
          {localize('com_nav_my_files')}
        </Menu.MenuItem>
        <Menu.MenuProvider store={helpMenu}>
          <Menu.MenuItem
            hideOnClick={false}
            render={
              <Menu.MenuButton
                data-tour="help-menu"
                showOnHover={true}
                onClick={(event: MouseEvent<HTMLButtonElement>) => {
                  event.stopPropagation();
                  helpMenu.toggle();
                }}
                className="select-item text-sm"
              />
            }
          >
            <GraduationCap className="icon-md" aria-hidden="true" />
            <span>{localize('com_ui_help')}</span>
            <ChevronRight className="ml-auto h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
          </Menu.MenuItem>
          <Menu.Menu
            portal={true}
            unmountOnHide={true}
            aria-label={localize('com_ui_help_description')}
            className="account-settings-popover popover-ui z-[130] w-[244px] rounded-lg"
          >
            <Menu.MenuItem onClick={() => navigate('/d/learn')} className="select-item text-sm">
              <BookOpen className="icon-md" aria-hidden="true" />
              {localize('com_ui_learning_hub')}
            </Menu.MenuItem>
            <Menu.MenuItem onClick={() => navigate('/d/faq')} className="select-item text-sm">
              <HelpCircle className="icon-md" aria-hidden="true" />
              {localize('com_ui_faq')}
            </Menu.MenuItem>
            <Menu.MenuItem
              disabled={feedbackFormUrl.length === 0}
              onClick={() => {
                if (!feedbackFormUrl) {
                  return;
                }
                window.open(feedbackFormUrl, '_blank', 'noopener,noreferrer');
              }}
              className="select-item text-sm"
            >
              <MessageSquare className="icon-md" aria-hidden="true" />
              {localize('com_ui_feedback_more_information')}
            </Menu.MenuItem>
          </Menu.Menu>
        </Menu.MenuProvider>
        <Menu.MenuItem onClick={() => setShowSettings(true)} className="select-item text-sm">
          <GearIcon className="icon-md" aria-hidden="true" />
          {localize('com_nav_settings')}
        </Menu.MenuItem>
        {user?.role === SystemRoles.ADMIN && (
          <Menu.MenuItem onClick={() => navigate('/d/admin')} className="select-item text-sm">
            <Shield className="icon-md" aria-hidden="true" />
            {localize('com_ui_admin_center')}
          </Menu.MenuItem>
        )}
        <DropdownMenuSeparator />
        <Menu.MenuItem onClick={() => logout()} className="select-item text-sm">
          <LogOut className="icon-md" aria-hidden="true" />
          {localize('com_nav_log_out')}
        </Menu.MenuItem>
      </Menu.Menu>
      {showFiles && (
        <MyFilesModal
          open={showFiles}
          onOpenChange={setShowFiles}
          triggerRef={accountSettingsButtonRef}
        />
      )}
      {showSettings && <Settings open={showSettings} onOpenChange={setShowSettings} />}
    </Menu.MenuProvider>
  );
}

export default memo(AccountSettings);
