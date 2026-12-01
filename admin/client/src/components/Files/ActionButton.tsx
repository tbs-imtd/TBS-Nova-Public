import React from 'react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';

type ActionButtonProps = {
  onClick: () => void;
};

export default function ActionButton({ onClick }: ActionButtonProps) {
  const localize = useLocalize();
  return (
    <div className="w-32">
      <Button
        className="w-full rounded-md border border-gc-navy bg-surface-primary p-0 text-gc-navy hover:bg-gc-navy hover:text-white dark:border-gc-navy-light dark:text-gc-navy-light dark:hover:bg-gc-navy-light dark:hover:text-white"
        onClick={onClick}
      >
        {/* Action Button */}
        {localize('com_ui_action_button')}
      </Button>
    </div>
  );
}
