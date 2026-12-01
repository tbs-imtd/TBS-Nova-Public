import {
  AlertTriangle,
  BookOpen,
  Bot,
  Brain,
  BriefcaseBusiness,
  Cpu,
  FileSearch,
  Languages,
  MessageSquare,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Type,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  DeploymentModelCatalogue,
  ModelAssignment,
  ModelAssignmentKey,
  ModelPolicyDraftAssignments,
  ModelReasoningEffort,
  ModelVerbosity,
} from 'librechat-data-provider';
import { MODEL_ASSIGNMENT_KEYS } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { modelDisplayLabel, reasoningEffortLabel, verbosityLabel } from './modelPolicyLabels';

interface ModelPolicyAssignmentsProps {
  catalogue: DeploymentModelCatalogue;
  assignments: ModelPolicyDraftAssignments;
  isFrench: boolean;
  onChange: (assignmentKey: ModelAssignmentKey, assignment: ModelAssignment) => void;
}

const assignmentIcons: Record<ModelAssignmentKey, LucideIcon> = {
  chat_default: MessageSquare,
  work_default: BriefcaseBusiness,
  title_generation: Type,
  memory_agent: Brain,
  protected_b_default_agent: ShieldCheck,
  protected_b_source_analysis: FileSearch,
  protected_b_knowledge_base: BookOpen,
  deep_research: ScanSearch,
  agent_translation: Languages,
  agent_builder_describe: Sparkles,
  agent_builder_runtime: Bot,
};

const reasoningEfforts: ModelReasoningEffort[] = [
  'auto',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
];
const verbosityLevels: ModelVerbosity[] = ['auto', 'low', 'medium', 'high'];

const assignmentLabel = (
  key: ModelAssignmentKey,
  localize: ReturnType<typeof useLocalize>,
): string => {
  switch (key) {
    case 'chat_default':
      return localize('com_ui_admin_model_policy_role_chat');
    case 'work_default':
      return localize('com_ui_admin_model_policy_role_work');
    case 'title_generation':
      return localize('com_ui_admin_model_policy_role_title');
    case 'memory_agent':
      return localize('com_ui_admin_model_policy_role_memory');
    case 'protected_b_default_agent':
      return localize('com_ui_admin_model_policy_role_protected_b');
    case 'protected_b_source_analysis':
      return localize('com_ui_admin_model_policy_role_source_analysis');
    case 'protected_b_knowledge_base':
      return localize('com_ui_admin_model_policy_role_knowledge_base');
    case 'deep_research':
      return localize('com_ui_admin_model_policy_role_deep_research');
    case 'agent_translation':
      return localize('com_ui_admin_model_policy_role_translation');
    case 'agent_builder_describe':
      return localize('com_ui_admin_model_policy_role_agent_builder_describe');
    case 'agent_builder_runtime':
      return localize('com_ui_admin_model_policy_role_agent_builder_runtime');
  }
};

const defaultPreset: ModelAssignment['preset'] = {
  reasoningEffort: 'auto',
  verbosity: 'auto',
  allowUserReasoningOverride: false,
  onUnavailable: 'fail_closed',
};

const createDefaultAssignment = (modelId: string): ModelAssignment => ({
  modelId,
  preset: defaultPreset,
});

export default function ModelPolicyAssignments({
  catalogue,
  assignments,
  isFrench,
  onChange,
}: ModelPolicyAssignmentsProps) {
  const localize = useLocalize();

  return (
    <section aria-labelledby="model-policy-assignments-heading" className="space-y-4">
      <div>
        <h3
          id="model-policy-assignments-heading"
          className="text-lg font-semibold text-text-primary"
        >
          {localize('com_ui_admin_model_policy_assignments_title')}
        </h3>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_model_policy_assignments_desc')}
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {MODEL_ASSIGNMENT_KEYS.map((assignmentKey) => {
          const AssignmentIcon = assignmentIcons[assignmentKey];
          const assignment = assignments[assignmentKey];
          const model = catalogue.models.find((entry) => entry.id === assignment?.modelId);
          const preset = assignment?.preset ?? defaultPreset;
          const reasoningOptions = model
            ? reasoningEfforts.filter(
                (effort) =>
                  effort === 'auto' ||
                  effort === 'none' ||
                  model.capabilities.reasoningEfforts.includes(effort),
              )
            : reasoningEfforts;
          const verbosityOptions = model
            ? [
                'auto' as const,
                ...model.capabilities.verbosityLevels.filter((verbosity) => verbosity !== 'auto'),
              ]
            : verbosityLevels;

          return (
            <fieldset
              key={assignmentKey}
              className="rounded-lg border border-border-light bg-surface-primary p-4"
            >
              <legend className="px-1 text-sm font-semibold text-text-primary">
                <span className="inline-flex items-center gap-2">
                  <AssignmentIcon className="size-5 shrink-0" aria-hidden="true" />
                  {assignmentLabel(assignmentKey, localize)}
                </span>
              </legend>

              <div className="space-y-4">
                {assignmentKey === 'agent_builder_runtime' && (
                  <p className="text-xs text-text-secondary">
                    {localize('com_ui_admin_model_policy_role_agent_builder_runtime_note')}
                  </p>
                )}
                <label className="block text-sm font-medium text-text-secondary">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="size-4 shrink-0" aria-hidden="true" />
                    {localize('com_ui_admin_model_policy_model')}
                  </span>
                  <select
                    className="mt-1.5 h-10 w-full rounded-md border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus:border-gc-navy focus:outline-none focus:ring-2 focus:ring-gc-navy/20"
                    value={assignment?.modelId ?? ''}
                    onChange={(event) =>
                      onChange(
                        assignmentKey,
                        assignment == null
                          ? createDefaultAssignment(event.target.value)
                          : { ...assignment, modelId: event.target.value },
                      )
                    }
                    aria-label={`${assignmentLabel(assignmentKey, localize)} — ${localize('com_ui_admin_model_policy_model')}`}
                  >
                    <option value="">{localize('com_ui_admin_model_policy_select_model')}</option>
                    {catalogue.models.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {modelDisplayLabel(entry, isFrench)}
                        {modelDisplayLabel(entry, isFrench).toLowerCase() ===
                        entry.model.toLowerCase()
                          ? ''
                          : ` — ${entry.model}`}
                        {entry.availability === 'available'
                          ? ''
                          : ` — ${localize('com_ui_admin_model_policy_unavailable')}`}
                      </option>
                    ))}
                  </select>
                </label>

                {model != null && model.availability !== 'available' && (
                  <div
                    className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
                    role="status"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {localize('com_ui_admin_model_policy_model_unavailable_warning')}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-text-secondary">
                    {localize('com_ui_admin_model_policy_reasoning')}
                    <select
                      className="mt-1.5 h-9 w-full rounded-md border border-border-medium bg-surface-primary px-2.5 text-sm text-text-primary focus:border-gc-navy focus:outline-none focus:ring-2 focus:ring-gc-navy/20"
                      value={preset.reasoningEffort}
                      disabled={assignment == null}
                      onChange={(event) => {
                        if (assignment == null) {
                          return;
                        }
                        onChange(assignmentKey, {
                          ...assignment,
                          preset: {
                            ...assignment.preset,
                            reasoningEffort: event.target.value as ModelReasoningEffort,
                          },
                        });
                      }}
                    >
                      {reasoningOptions.map((effort) => (
                        <option key={effort} value={effort}>
                          {reasoningEffortLabel(effort, localize)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-medium text-text-secondary">
                    {localize('com_ui_admin_model_policy_verbosity')}
                    <select
                      className="mt-1.5 h-9 w-full rounded-md border border-border-medium bg-surface-primary px-2.5 text-sm text-text-primary focus:border-gc-navy focus:outline-none focus:ring-2 focus:ring-gc-navy/20"
                      value={preset.verbosity}
                      disabled={assignment == null}
                      onChange={(event) => {
                        if (assignment == null) {
                          return;
                        }
                        onChange(assignmentKey, {
                          ...assignment,
                          preset: {
                            ...assignment.preset,
                            verbosity: event.target.value as ModelVerbosity,
                          },
                        });
                      }}
                    >
                      {verbosityOptions.map((verbosity) => (
                        <option key={verbosity} value={verbosity}>
                          {verbosityLabel(verbosity, localize)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex items-start gap-2 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 rounded border-border-medium text-gc-navy focus:ring-gc-navy"
                      checked={preset.allowUserReasoningOverride}
                      disabled={assignment == null}
                      onChange={(event) => {
                        if (assignment == null) {
                          return;
                        }
                        onChange(assignmentKey, {
                          ...assignment,
                          preset: {
                            ...assignment.preset,
                            allowUserReasoningOverride: event.target.checked,
                          },
                        });
                      }}
                    />
                    {localize('com_ui_admin_model_policy_user_override')}
                  </label>

                  <label className="block text-xs font-medium text-text-secondary">
                    {localize('com_ui_admin_model_policy_on_unavailable')}
                    <select
                      className="mt-1.5 h-9 w-full rounded-md border border-border-medium bg-surface-primary px-2.5 text-sm text-text-primary focus:border-gc-navy focus:outline-none focus:ring-2 focus:ring-gc-navy/20"
                      value={preset.onUnavailable}
                      disabled={assignment == null}
                      onChange={(event) => {
                        if (assignment == null) {
                          return;
                        }
                        onChange(assignmentKey, {
                          ...assignment,
                          preset: {
                            ...assignment.preset,
                            onUnavailable: event.target.value as
                              | 'use_catalogue_fallback'
                              | 'fail_closed',
                          },
                        });
                      }}
                    >
                      <option value="fail_closed">
                        {localize('com_ui_admin_model_policy_fail_closed')}
                      </option>
                      <option value="use_catalogue_fallback">
                        {localize('com_ui_admin_model_policy_use_fallback')}
                      </option>
                    </select>
                  </label>
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>
    </section>
  );
}
