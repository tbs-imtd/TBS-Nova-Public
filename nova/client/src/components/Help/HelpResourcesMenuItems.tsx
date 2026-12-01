import * as Menu from '@ariakit/react/menu';
import { BookOpen, HelpCircle, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useOnboardingTour } from '~/components/Tour';
import { useLocalize } from '~/hooks';

export default function HelpResourcesMenuItems() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { canReplay, openLibrary } = useOnboardingTour();

  return (
    <>
      {canReplay && (
        <Menu.MenuItem
          onClick={() => window.requestAnimationFrame(() => openLibrary('help'))}
          className="select-item text-sm"
        >
          <Sparkles className="icon-md" aria-hidden="true" />
          {localize('com_ui_tour_library_title')}
        </Menu.MenuItem>
      )}
      <Menu.MenuItem onClick={() => navigate('/d/learn')} className="select-item text-sm">
        <BookOpen className="icon-md" aria-hidden="true" />
        {localize('com_ui_learning_academy_title')}
      </Menu.MenuItem>
      <Menu.MenuItem
        onClick={() => navigate('/d/learn?section=support')}
        className="select-item text-sm"
      >
        <HelpCircle className="icon-md" aria-hidden="true" />
        {localize('com_ui_learning_nav_support')}
      </Menu.MenuItem>
    </>
  );
}
