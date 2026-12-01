import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { NotificationsBell } from '~/components/Notifications';
import useLogoPaths from '~/hooks/useLogoPaths';
import { useLocalize } from '~/hooks';
import LanguageToggle from './LanguageToggle';

interface DashboardHeaderProps {
  /** Page title displayed next to the logo. */
  title: string;
  /** Optional sidebar toggle element, typically rendered only on mobile. */
  sidebarToggle?: ReactNode;
}

export default function DashboardHeader({ title, sidebarToggle }: DashboardHeaderProps) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { logoNavy, logoWhite } = useLogoPaths();

  return (
    <header className="flex items-center justify-between border-b border-border-light px-4 py-3">
      {/* Left: sidebar toggle + logo + separator + page title */}
      <div className="flex items-center gap-3">
        {sidebarToggle}
        <button
          type="button"
          onClick={() => navigate('/c/new')}
          className="flex items-center"
          aria-label={localize('com_ui_home')}
        >
          <img
            src={logoNavy}
            alt={localize('com_ui_brand_name')}
            className="h-7 w-auto dark:hidden"
          />
          <img
            src={logoWhite}
            alt={localize('com_ui_brand_name')}
            className="hidden h-7 w-auto brightness-0 invert dark:block"
          />
        </button>
        <div className="h-5 w-px bg-border-medium" aria-hidden="true" />
        <h1 className="text-base font-semibold text-text-primary">{title}</h1>
      </div>

      {/* Right: language toggle + back to chat */}
      <div className="flex items-center gap-3">
        <NotificationsBell />
        <LanguageToggle />
        <button
          type="button"
          onClick={() => navigate('/c/new')}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
          aria-label={localize('com_ui_back_to_chat')}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{localize('com_ui_back_to_chat')}</span>
        </button>
      </div>
    </header>
  );
}
