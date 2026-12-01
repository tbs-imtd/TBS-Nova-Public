import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button, Spinner } from '@librechat/client';
import type { TAdminAgentVersionDetail } from 'librechat-data-provider';
import { useGetAdminAgentSensitiveDetailsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { formatDate } from './utils';

type AgentSensitiveDetailsPanelProps = {
  agentId: string;
};

type RevisionFieldProps = {
  label: string;
  value?: string | null;
  multiline?: boolean;
  scrollable?: boolean;
};

type RevisionCardProps = {
  agentId: string;
  version: TAdminAgentVersionDetail;
};

const sectionButtonClass =
  'flex w-full items-center justify-between rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-left text-sm font-medium text-text-primary transition hover:bg-surface-hover';

function RevisionField({ label, value, multiline, scrollable }: RevisionFieldProps) {
  const localize = useLocalize();
  const content = value?.trim() || localize('com_ui_admin_agents_empty_value');

  if (scrollable) {
    return (
      <div className="md:col-span-2">
        <p className="text-xs uppercase tracking-wide text-text-tertiary">{label}</p>
        <div className="bg-surface-secondary/40 mt-1 max-h-48 overflow-y-auto rounded-lg border border-border-light px-3 py-2">
          <p className="whitespace-pre-wrap break-words text-sm text-text-primary">{content}</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-text-tertiary">{label}</p>
      <p
        className={
          multiline
            ? 'mt-1 whitespace-pre-wrap break-words text-sm text-text-primary'
            : 'mt-1 break-words text-sm text-text-primary'
        }
      >
        {content}
      </p>
    </div>
  );
}

function RevisionCard({ agentId, version }: RevisionCardProps) {
  const localize = useLocalize();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="rounded-lg border border-border-light bg-surface-primary">
      <button type="button" className={sectionButtonClass} onClick={() => setIsOpen(!isOpen)}>
        <span>
          {localize('com_ui_admin_agents_version_heading', {
            version: version.versionNumber,
          })}
          <span className="ml-2 text-xs font-normal text-text-secondary">
            {formatDate(version.updatedAt ?? version.createdAt)}
          </span>
        </span>
        {isOpen ? (
          <ChevronDown className="h-4 w-4 text-text-secondary" />
        ) : (
          <ChevronRight className="h-4 w-4 text-text-secondary" />
        )}
      </button>
      {isOpen && (
        <div className="space-y-4 border-t border-border-light px-3 py-3">
          <div className="grid gap-3 md:grid-cols-2">
            <RevisionField label={localize('com_ui_admin_agents_agent_id')} value={agentId} />
            <RevisionField
              label={localize('com_ui_admin_agents_filter_category_label')}
              value={version.category}
            />
            <RevisionField
              label={localize('com_ui_created')}
              value={formatDate(version.createdAt)}
            />
            <RevisionField
              label={localize('com_ui_admin_agents_updated')}
              value={formatDate(version.updatedAt)}
            />
            <RevisionField
              label={localize('com_ui_admin_agents_name_en')}
              value={version.name_en ?? version.name}
            />
            <RevisionField
              label={localize('com_ui_admin_agents_name_fr')}
              value={version.name_fr}
            />
            <RevisionField
              label={localize('com_ui_admin_agents_description_en')}
              value={version.description_en ?? version.description}
              multiline
            />
            <RevisionField
              label={localize('com_ui_admin_agents_description_fr')}
              value={version.description_fr}
              multiline
            />
            <RevisionField label={localize('com_ui_admin_agents_model')} value={version.model} />
            <RevisionField
              label={localize('com_ui_admin_agents_instructions')}
              value={version.instructions}
              scrollable
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function AgentSensitiveDetailsPanel({ agentId }: AgentSensitiveDetailsPanelProps) {
  const localize = useLocalize();
  const [isOpen, setIsOpen] = useState(false);
  const detailsQuery = useGetAdminAgentSensitiveDetailsQuery(agentId, { enabled: isOpen });
  const versions = detailsQuery.data?.versions ?? [];

  return (
    <section className="bg-surface-secondary/30 space-y-3 rounded-xl border border-border-light p-4">
      <button type="button" className={sectionButtonClass} onClick={() => setIsOpen(!isOpen)}>
        <span>{localize('com_ui_admin_agents_revision_history')}</span>
        {isOpen ? (
          <ChevronDown className="h-4 w-4 text-text-secondary" />
        ) : (
          <ChevronRight className="h-4 w-4 text-text-secondary" />
        )}
      </button>

      {isOpen && (
        <div className="space-y-3">
          {detailsQuery.isLoading && (
            <div className="flex justify-center py-4">
              <Spinner className="h-5 w-5" />
            </div>
          )}
          {detailsQuery.isError && (
            <div className="space-y-3 rounded-lg border border-dashed border-border-medium p-4">
              <p className="text-sm text-text-secondary">
                {localize('com_ui_admin_agents_sensitive_details_load_error')}
              </p>
              <Button size="sm" variant="outline" onClick={() => void detailsQuery.refetch()}>
                {localize('com_ui_retry')}
              </Button>
            </div>
          )}
          {!detailsQuery.isLoading && !detailsQuery.isError && versions.length === 0 && (
            <p className="text-sm text-text-secondary">
              {localize('com_ui_admin_agents_version_history_empty')}
            </p>
          )}
          {!detailsQuery.isLoading &&
            !detailsQuery.isError &&
            versions.map((version) => (
              <RevisionCard key={version.versionNumber} agentId={agentId} version={version} />
            ))}
        </div>
      )}
    </section>
  );
}
