import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { Input } from '@librechat/client';
import { useLocalize } from '~/hooks';

const MAX_LENGTH = 120;

const Description = ({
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
  const [description, setDescription] = useState(initialValue || '');
  const [charCount, setCharCount] = useState(initialValue?.length || 0);

  useEffect(() => {
    setDescription(initialValue || '');
    setCharCount(initialValue?.length || 0);
  }, [initialValue]);

  useEffect(() => {
    setCharCount(description.length);
  }, [description]);

  const handleInputChange: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    if (e.target.value.length <= MAX_LENGTH) {
      setDescription(e.target.value);
      onValueChange?.(e.target.value);
    }
  };

  if (disabled && !description) {
    return null;
  }

  return (
    <div>
      <label htmlFor="prompt-description" className="mb-1 block px-1 text-sm text-text-secondary">
        {localize('com_ui_description_placeholder')}
      </label>
      <div className="relative flex h-10 items-center gap-1 rounded-xl border border-border-medium pl-4 pr-2 text-sm text-text-secondary">
        <Info className="icon-sm shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <Input
            type="text"
            id="prompt-description"
            tabIndex={tabIndex}
            disabled={disabled}
            value={description}
            onChange={handleInputChange}
            className="w-full border-none pr-14"
            aria-label={localize('com_ui_description_placeholder')}
          />
        </div>
        {!disabled && (
          <span className="absolute right-2 shrink-0 text-xs text-text-secondary md:text-sm">{`${charCount}/${MAX_LENGTH}`}</span>
        )}
      </div>
    </div>
  );
};

export default Description;
