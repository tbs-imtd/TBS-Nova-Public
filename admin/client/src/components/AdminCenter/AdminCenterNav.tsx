import type { RefObject } from 'react';
import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  LayoutGrid,
  Lock,
  Settings,
  Shield,
  Users,
  X,
  DollarSign,
  Cpu,
  BookOpenText,
  Bell,
  Mail,
  Bot,
  Sparkles,
  ClipboardList,
  ListChecks,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type AdminNavItem = {
  to: string;
  labelKey?: TranslationKeys;
  label?: string;
  icon: LucideIcon;
};

const navItems: AdminNavItem[] = [
  { to: '/d/admin/overview', labelKey: 'com_ui_admin_overview', icon: LayoutGrid },
  { to: '/d/admin/users', labelKey: 'com_ui_admin_users', icon: Users },
  { to: '/d/admin/roles', labelKey: 'com_ui_admin_roles', icon: Settings },
  { to: '/d/admin/usage', labelKey: 'com_ui_admin_usage', icon: BarChart3 },
  {
    to: '/d/admin/usage-requests',
    labelKey: 'com_ui_admin_usage_requests',
    icon: ClipboardList,
  },
  { to: '/d/admin/security', labelKey: 'com_ui_admin_security', icon: Lock },
  { to: '/d/admin/guardrails', labelKey: 'com_ui_admin_guardrails', icon: Shield },
  { to: '/d/admin/finops', labelKey: 'com_ui_admin_finops', icon: DollarSign },
  { to: '/d/admin/models', labelKey: 'com_ui_admin_models', icon: Cpu },
  { to: '/d/admin/web-services', labelKey: 'com_ui_admin_ai_capabilities', icon: Sparkles },
  { to: '/d/admin/command-center', labelKey: 'com_ui_admin_command_center', icon: ListChecks },
  { to: '/d/admin/agents', labelKey: 'com_ui_admin_agents', icon: Bot },
  { to: '/d/admin/knowledge-bases', labelKey: 'com_ui_admin_knowledge_bases', icon: BookOpenText },
  { to: '/d/admin/notifications', labelKey: 'com_ui_admin_notifications', icon: Bell },
  { to: '/d/admin/email', labelKey: 'com_ui_admin_email', icon: Mail },
];

export default function AdminCenterNav({
  onClose,
  closePanelRef,
}: {
  onClose?: () => void;
  closePanelRef?: RefObject<HTMLButtonElement>;
}) {
  const localize = useLocalize();

  return (
    <aside
      aria-label={localize('com_ui_admin_center')}
      className="flex h-full min-h-0 w-[260px] flex-col gap-2 overflow-hidden rounded-xl border border-border-light bg-surface-primary p-3"
    >
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <Shield className="h-4 w-4" aria-hidden={true} />
          {localize('com_ui_admin_center')}
        </div>
        {onClose && (
          <button
            ref={closePanelRef}
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
            aria-label={localize('com_ui_close')}
          >
            <X className="h-4 w-4" aria-hidden={true} />
          </button>
        )}
      </div>
      <nav className="scrollbar-gutter-stable flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
                  isActive
                    ? 'bg-surface-tertiary text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )
              }
            >
              <Icon className="h-4 w-4" aria-hidden={true} />
              {item.labelKey ? localize(item.labelKey) : item.label}
            </NavLink>
          );
        })}
      </nav>
    </aside>
  );
}
