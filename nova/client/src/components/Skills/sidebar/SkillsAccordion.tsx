import { SystemRoles } from 'librechat-data-provider';
import { AdminSettings } from '~/components/Skills/buttons';
import SkillsSidePanel from './SkillsSidePanel';
import { useAuthContext } from '~/hooks';

export default function SkillsAccordion() {
  const { user } = useAuthContext();
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <SkillsSidePanel className="min-h-0 flex-1 border-r-0" />
      {user?.role === SystemRoles.ADMIN && (
        <div className="flex w-full flex-shrink-0 items-center justify-end px-4 pb-2">
          <AdminSettings />
        </div>
      )}
    </div>
  );
}
