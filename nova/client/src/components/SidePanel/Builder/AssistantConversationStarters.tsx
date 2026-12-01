import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { Constants } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

interface AssistantConversationStartersProps {
  field: {
    value: string[];
    onChange: (value: string[]) => void;
  };
  inputClass: string;
  labelClass: string;
  inputId?: string;
  label?: string;
  placeholder?: string;
}

const AssistantConversationStarters: React.FC<AssistantConversationStartersProps> = ({
  field,
  inputClass,
  labelClass,
  inputId = 'conversation_starters',
  label,
  placeholder,
}) => {
  const localize = useLocalize();
  const [newStarter, setNewStarter] = useState('');
  const resolvedLabel = label ?? localize('com_assistants_conversation_starters');
  const resolvedPlaceholder =
    placeholder ?? localize('com_assistants_conversation_starters_placeholder');

  const handleAddStarter = () => {
    if (newStarter.trim() && field.value.length < Constants.MAX_CONVO_STARTERS) {
      const newValues = [newStarter, ...field.value];
      field.onChange(newValues);
      setNewStarter('');
    }
  };

  const handleDeleteStarter = (index: number) => {
    const newValues = field.value.filter((_, i) => i !== index);
    field.onChange(newValues);
  };

  const hasReachedMax = field.value.length >= Constants.MAX_CONVO_STARTERS;

  return (
    <div className="relative">
      <label className={labelClass} htmlFor={hasReachedMax ? undefined : inputId}>
        {resolvedLabel}
      </label>
      <div className="mt-4 space-y-2">
        {hasReachedMax ? (
          <p className="text-xs text-text-secondary" role="status" aria-live="polite">
            {localize('com_assistants_starters_capacity', {
              0: field.value.length,
              1: Constants.MAX_CONVO_STARTERS,
            })}
          </p>
        ) : (
          <div className="relative">
            <input
              id={inputId}
              value={newStarter}
              maxLength={64}
              className={`${inputClass} pr-10`}
              type="text"
              placeholder={resolvedPlaceholder}
              onChange={(event) => setNewStarter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') {
                  return;
                }
                event.preventDefault();
                handleAddStarter();
              }}
            />
            <TooltipAnchor
              side="top"
              description={localize('com_ui_add')}
              render={
                <button
                  type="button"
                  aria-label={localize('com_ui_add')}
                  className="absolute right-1 top-1 flex size-7 items-center justify-center rounded-lg transition-colors duration-200 hover:bg-surface-hover"
                  onClick={handleAddStarter}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </button>
              }
            />
          </div>
        )}
        {field.value.map((starter, index) => (
          <div key={index} className="relative">
            <input
              value={starter}
              onChange={(e) => {
                const newValue = [...field.value];
                newValue[index] = e.target.value;
                field.onChange(newValue);
              }}
              className={`${inputClass} pr-10`}
              type="text"
              maxLength={64}
              aria-label={`${resolvedLabel} ${index + 1}`}
            />
            <TooltipAnchor
              side="top"
              description={localize('com_ui_delete')}
              render={
                <button
                  type="button"
                  aria-label={localize('com_ui_delete')}
                  className="absolute right-1 top-1 flex size-7 items-center justify-center rounded-lg transition-colors duration-200 hover:bg-surface-hover"
                  onClick={() => handleDeleteStarter(index)}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export default AssistantConversationStarters;
