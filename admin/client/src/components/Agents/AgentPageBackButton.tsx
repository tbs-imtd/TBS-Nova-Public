import { ArrowLeft } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';

type AgentPageBackButtonProps = {
  onClick: () => void;
};

export default function AgentPageBackButton({ onClick }: AgentPageBackButtonProps) {
  const localize = useLocalize();

  return (
    <Button
      variant="outline"
      size="icon"
      className="rounded-full"
      onClick={onClick}
      aria-label={localize('com_ui_back')}
    >
      <ArrowLeft className="h-4 w-4" />
    </Button>
  );
}
