import { useRecoilState } from 'recoil';
import { Check } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';
import store from '~/store';

export default function AutoSendPrompt({
  onCheckedChange,
}: {
  onCheckedChange?: (value: boolean) => void;
}) {
  const [autoSendPrompts, setAutoSendPrompts] = useRecoilState<boolean>(store.autoSendPrompts);
  const localize = useLocalize();

  const handleCheckedChange = (value: boolean) => {
    setAutoSendPrompts(value);
    if (onCheckedChange) {
      onCheckedChange(value);
    }
  };

  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => handleCheckedChange(!autoSendPrompts)}
      aria-label={localize('com_nav_auto_send_prompts')}
      aria-pressed={autoSendPrompts}
      className={`relative h-9 w-full gap-2 rounded-lg border-border-light font-medium ${autoSendPrompts ? 'bg-surface-hover hover:bg-surface-hover' : ''}`}
    >
      <span
        aria-hidden="true"
        className={`flex size-4 items-center justify-center rounded border ${autoSendPrompts ? 'border-gc-navy bg-gc-navy text-white dark:border-gc-navy-light dark:bg-gc-navy-light dark:text-gc-navy' : 'border-border-heavy bg-transparent'}`}
      >
        {autoSendPrompts && <Check className="h-3 w-3" strokeWidth={3} />}
      </span>
      {localize('com_nav_auto_send_prompts')}
    </Button>
  );
}
