import { useEffect, useState } from 'react';
import { Input } from '@librechat/client';
import { SquareSlash } from 'lucide-react';
import { Constants } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

const Command = ({
  initialValue,
  onValueChange,
  disabled,
  tabIndex,
}: {
  initialValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  tabIndex?: number;
}) => {
  const localize = useLocalize();
  const [command, setCommand] = useState(initialValue || '');
  const [charCount, setCharCount] = useState(initialValue?.length || 0);

  useEffect(() => {
    setCommand(initialValue || '');
    setCharCount(initialValue?.length || 0);
  }, [initialValue]);

  useEffect(() => {
    setCharCount(command.length);
  }, [command]);

  const handleInputChange: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    let newValue = e.target.value.toLowerCase();

    newValue = newValue.replace(/\s/g, '-').replace(/[^a-z0-9-]/g, '');

    if (newValue.length <= Constants.COMMANDS_MAX_LENGTH) {
      setCommand(newValue);
      onValueChange?.(newValue);
    }
  };

  if (disabled === true && !command) {
    return null;
  }

  return (
    <div>
      <label htmlFor="prompt-command" className="mb-1 block px-1 text-sm text-text-secondary">
        {localize('com_ui_command_placeholder')}
      </label>
      <div className="relative flex h-10 items-center gap-1 rounded-xl border border-border-medium pl-4 pr-2 text-sm text-text-secondary">
        <SquareSlash className="icon-sm shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <Input
            type="text"
            id="prompt-command"
            tabIndex={tabIndex}
            disabled={disabled}
            value={command}
            onChange={handleInputChange}
            className="w-full border-none pr-14"
            aria-label={localize('com_ui_command_placeholder')}
          />
        </div>
        {disabled !== true && (
          <span className="absolute right-2 shrink-0 text-xs text-text-secondary md:text-sm">{`${charCount}/${Constants.COMMANDS_MAX_LENGTH}`}</span>
        )}
      </div>
    </div>
  );
};

export default Command;
