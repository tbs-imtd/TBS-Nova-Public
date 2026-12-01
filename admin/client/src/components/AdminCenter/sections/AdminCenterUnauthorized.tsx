import { useNavigate } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { Button } from '@librechat/client';

export default function AdminCenterUnauthorized() {
  const localize = useLocalize();
  const navigate = useNavigate();

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center gap-4 bg-surface-primary p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-tertiary text-text-primary">
        <ShieldOff className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="space-y-2">
        <h1 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_access_denied')}
        </h1>
        <p className="text-sm text-text-secondary">{localize('com_ui_admin_access_denied_body')}</p>
      </div>
      <Button variant="outline" onClick={() => navigate('/c/new')}>
        {localize('com_ui_back_to_chat')}
      </Button>
    </div>
  );
}
