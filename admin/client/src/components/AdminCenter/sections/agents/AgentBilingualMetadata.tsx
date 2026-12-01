import { Button } from '@librechat/client';
import type { TAdminAgentListItem } from 'librechat-data-provider';
import { useGetAdminAgentSensitiveDetailsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import {
  formatDate,
  getAgentTitle,
  getMissingBilingualFields,
  type AgentBilingualFieldKey,
} from './utils';

type AgentBilingualMetadataProps = {
  agent: TAdminAgentListItem;
  onEdit: () => void;
  isEditDisabled?: boolean;
};

type LocalizedFieldProps = {
  label: string;
  value?: string | null;
  multiline?: boolean;
  emptyLabel?: string;
  isMissing?: boolean;
};

const bilingualFieldLabelKeys: Record<AgentBilingualFieldKey, string> = {
  name_en: 'com_ui_admin_agents_name_en',
  name_fr: 'com_ui_admin_agents_name_fr',
  description_en: 'com_ui_admin_agents_description_en',
  description_fr: 'com_ui_admin_agents_description_fr',
};

function LocalizedField({ label, value, multiline, emptyLabel, isMissing }: LocalizedFieldProps) {
  const localize = useLocalize();
  const displayValue =
    value?.trim() || emptyLabel || localize('com_ui_admin_agents_missing_locale_value');

  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-text-tertiary">{label}</p>
      <p
        className={
          multiline
            ? 'mt-1 whitespace-pre-wrap text-sm text-text-primary'
            : 'mt-1 text-sm text-text-primary'
        }
      >
        {displayValue}
      </p>
      {isMissing && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          {localize('com_ui_admin_agents_bilingual_field_required')}
        </p>
      )}
    </div>
  );
}

export default function AgentBilingualMetadata({
  agent,
  onEdit,
  isEditDisabled,
}: AgentBilingualMetadataProps) {
  const localize = useLocalize();
  const detailsQuery = useGetAdminAgentSensitiveDetailsQuery(agent.id);
  const details = detailsQuery.data;
  const emptyValue = localize('com_ui_admin_agents_empty_value');
  const missingFields = getMissingBilingualFields(agent);
  const missingFieldSet = new Set(missingFields);
  const instructions =
    detailsQuery.isLoading && !details?.instructions
      ? localize('com_ui_loading')
      : details?.instructions?.trim() || emptyValue;

  return (
    <section className="bg-surface-secondary/30 space-y-4 rounded-xl border border-border-light p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-text-primary">{getAgentTitle(agent)}</h3>
          <p className="text-xs text-text-secondary">{agent.id}</p>
        </div>
        <Button size="sm" variant="submit" onClick={onEdit} disabled={isEditDisabled}>
          {localize('com_ui_admin_agents_edit')}
        </Button>
      </div>
      <div className="grid gap-2 border-y border-border-light py-3 text-sm text-text-primary sm:grid-cols-2 lg:grid-cols-4">
        <p>
          {localize('com_ui_admin_agents_category_label', { value: agent.category ?? 'general' })}
        </p>
        <p>
          {localize('com_ui_admin_agents_created_label', { value: formatDate(agent.createdAt) })}
        </p>
        <p>
          {localize('com_ui_admin_agents_updated_label', { value: formatDate(agent.updatedAt) })}
        </p>
        {agent.deletion?.deletedAt && (
          <p>
            {localize('com_ui_admin_agents_deleted_label', {
              value: formatDate(agent.deletion.deletedAt),
            })}
          </p>
        )}
      </div>
      <h4 className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_admin_agents_agent_information')}
      </h4>
      {missingFields.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-medium">{localize('com_ui_admin_agents_bilingual_required_title')}</p>
          <p className="mt-1 opacity-90">
            {localize('com_ui_admin_agents_bilingual_required_help')}
          </p>
          <ul className="mt-2 list-disc space-y-0.5 pl-4">
            {missingFields.map((field) => (
              <li key={field}>
                {localize(bilingualFieldLabelKeys[field] as Parameters<typeof localize>[0])}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <LocalizedField
          label={localize('com_ui_admin_agents_name_en')}
          value={agent.name_en}
          isMissing={missingFieldSet.has('name_en')}
        />
        <LocalizedField
          label={localize('com_ui_admin_agents_name_fr')}
          value={agent.name_fr}
          isMissing={missingFieldSet.has('name_fr')}
        />
        <LocalizedField
          label={localize('com_ui_admin_agents_description_en')}
          value={agent.description_en}
          multiline
          isMissing={missingFieldSet.has('description_en')}
        />
        <LocalizedField
          label={localize('com_ui_admin_agents_description_fr')}
          value={agent.description_fr}
          multiline
          isMissing={missingFieldSet.has('description_fr')}
        />
        <LocalizedField
          label={localize('com_ui_admin_agents_model')}
          value={details?.model}
          emptyLabel={detailsQuery.isLoading ? localize('com_ui_loading') : emptyValue}
        />
      </div>
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wide text-text-tertiary">
          {localize('com_ui_admin_agents_instructions')}
        </p>
        <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-border-light bg-surface-primary px-3 py-2">
          <p className="whitespace-pre-wrap break-words text-sm text-text-primary">
            {instructions}
          </p>
        </div>
      </div>
    </section>
  );
}
