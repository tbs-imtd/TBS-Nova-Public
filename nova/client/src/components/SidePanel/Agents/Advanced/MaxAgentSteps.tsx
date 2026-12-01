import { useController, useFormContext } from 'react-hook-form';
import { AGENT_DRAFT_V1_MAX_RECURSION_LIMIT } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { useAgentPanelContext } from '~/Providers';
import { useLocalize } from '~/hooks';

export default function MaxAgentSteps({ variant = 'panel' }: { variant?: 'panel' | 'builder' }) {
  const localize = useLocalize();
  const { control, setValue } = useFormContext<AgentForm>();
  const { field } = useController({ name: 'recursion_limit', control });
  const { agentsConfig } = useAgentPanelContext();
  const configuredMaximum = agentsConfig?.maxRecursionLimit;
  const maximum =
    typeof configuredMaximum === 'number' &&
    Number.isInteger(configuredMaximum) &&
    configuredMaximum > 0
      ? Math.min(configuredMaximum, AGENT_DRAFT_V1_MAX_RECURSION_LIMIT)
      : AGENT_DRAFT_V1_MAX_RECURSION_LIMIT;
  const id = variant === 'builder' ? 'builder-recursion-limit' : 'agent-recursion-limit';

  const applyLimit = (value: number | undefined) => {
    setValue('recursion_limit', value, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  };

  return (
    <div className="flex-1 space-y-3">
      <div>
        <label className="text-sm font-semibold text-text-primary" htmlFor={id}>
          {localize('com_ui_agent_recursion_limit')}
        </label>
        <p id={`${id}-description`} className="mt-0.5 text-xs text-text-secondary">
          {variant === 'builder'
            ? localize('com_agents_builder_advanced_max_steps_desc')
            : localize('com_ui_agent_recursion_limit_info')}
        </p>
      </div>
      <input
        id={id}
        ref={field.ref}
        name={field.name}
        onBlur={field.onBlur}
        type="number"
        min={1}
        max={maximum}
        step={1}
        aria-describedby={`${id}-description`}
        value={field.value ?? ''}
        onChange={(event) => {
          const parsedValue = event.target.valueAsNumber;
          const value = Number.isFinite(parsedValue)
            ? Math.min(Math.max(Math.trunc(parsedValue), 1), maximum)
            : undefined;
          applyLimit(value);
        }}
        placeholder={localize('com_agents_builder_advanced_max_steps_placeholder')}
        className="w-40 rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit"
      />
    </div>
  );
}
