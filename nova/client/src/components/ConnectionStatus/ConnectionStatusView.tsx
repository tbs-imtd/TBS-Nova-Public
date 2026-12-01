import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { useRecoilValue } from 'recoil';
import {
  Activity,
  AlertTriangle,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  Code2,
  Database,
  HardDrive,
  KeyRound,
  MinusCircle,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  ConnectionFailureReason,
  ConnectionGroup,
  ConnectionId,
  ConnectionState,
  ConnectionStatus,
} from 'librechat-data-provider';
import { DashboardHeader } from '~/components/ui';
import { useConnectionStatusQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import store from '~/store';
import { cn } from '~/utils';

const GROUPS: ConnectionGroup[] = ['core', 'ai', 'platform'];

const CONNECTION_META: Record<
  ConnectionId,
  { icon: LucideIcon; nameKey: string; descriptionKey: string }
> = {
  mongodb: {
    icon: Database,
    nameKey: 'com_ui_connections_mongodb',
    descriptionKey: 'com_ui_connections_mongodb_description',
  },
  redis: {
    icon: Boxes,
    nameKey: 'com_ui_connections_redis',
    descriptionKey: 'com_ui_connections_redis_description',
  },
  meilisearch: {
    icon: Search,
    nameKey: 'com_ui_connections_meilisearch',
    descriptionKey: 'com_ui_connections_meilisearch_description',
  },
  foundry: {
    icon: BrainCircuit,
    nameKey: 'com_ui_connections_foundry',
    descriptionKey: 'com_ui_connections_foundry_description',
  },
  azure_ai_search: {
    icon: Search,
    nameKey: 'com_ui_connections_azure_ai_search',
    descriptionKey: 'com_ui_connections_azure_ai_search_description',
  },
  rag: {
    icon: Activity,
    nameKey: 'com_ui_connections_rag',
    descriptionKey: 'com_ui_connections_rag_description',
  },
  postgresql: {
    icon: Database,
    nameKey: 'com_ui_connections_postgresql',
    descriptionKey: 'com_ui_connections_postgresql_description',
  },
  code_executor: {
    icon: Code2,
    nameKey: 'com_ui_connections_code_executor',
    descriptionKey: 'com_ui_connections_code_executor_description',
  },
  blob_storage: {
    icon: HardDrive,
    nameKey: 'com_ui_connections_blob_storage',
    descriptionKey: 'com_ui_connections_blob_storage_description',
  },
  entra_id: {
    icon: ShieldCheck,
    nameKey: 'com_ui_connections_entra_id',
    descriptionKey: 'com_ui_connections_entra_id_description',
  },
  key_vault: {
    icon: KeyRound,
    nameKey: 'com_ui_connections_key_vault',
    descriptionKey: 'com_ui_connections_key_vault_description',
  },
};

const STATUS_META: Record<
  ConnectionState,
  { icon: LucideIcon; labelKey: string; className: string }
> = {
  connected: {
    icon: CheckCircle2,
    labelKey: 'com_ui_connections_status_connected',
    className:
      'bg-green-100 text-green-900 ring-green-700/30 dark:bg-green-950 dark:text-green-200 dark:ring-green-300/30',
  },
  failed: {
    icon: AlertTriangle,
    labelKey: 'com_ui_connections_status_failed',
    className:
      'bg-red-100 text-red-950 ring-red-700/30 dark:bg-red-950 dark:text-red-200 dark:ring-red-300/30',
  },
  not_configured: {
    icon: MinusCircle,
    labelKey: 'com_ui_connections_status_not_configured',
    className:
      'bg-gray-100 text-gray-900 ring-gray-600/30 dark:bg-gray-800 dark:text-gray-100 dark:ring-gray-300/30',
  },
};

const REASON_KEYS: Record<ConnectionFailureReason, string> = {
  timeout: 'com_ui_connections_reason_timeout',
  unauthorized: 'com_ui_connections_reason_unauthorized',
  unreachable: 'com_ui_connections_reason_unreachable',
  misconfigured: 'com_ui_connections_reason_misconfigured',
};

const GROUP_KEYS: Record<ConnectionGroup, string> = {
  core: 'com_ui_connections_group_core',
  ai: 'com_ui_connections_group_ai',
  platform: 'com_ui_connections_group_platform',
};

const formatDateTime = (value: string, language: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat(language.toLowerCase().startsWith('fr') ? 'fr-CA' : 'en-CA', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date);
};

function StatusBadge({ status }: { status: ConnectionState }) {
  const localize = useLocalize();
  const meta = STATUS_META[status];
  const Icon = meta.icon;

  return (
    <span
      className={cn(
        'inline-flex min-w-[8.75rem] items-center justify-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset',
        meta.className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {localize(meta.labelKey)}
    </span>
  );
}

function ConnectionRow({ connection }: { connection: ConnectionStatus }) {
  const localize = useLocalize();
  const meta = CONNECTION_META[connection.id];
  const Icon = meta.icon;
  const isDownstream = connection.check === 'via_rag';

  return (
    <li
      className={cn(
        'relative grid gap-4 border-t border-border-light px-4 py-4 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-6',
        isDownstream && 'bg-surface-secondary/40 sm:pl-14',
      )}
    >
      {isDownstream ? (
        <span
          className="absolute bottom-1/2 left-7 top-0 hidden w-4 rounded-bl-lg border-b border-l border-border-medium sm:block"
          aria-hidden="true"
        />
      ) : null}
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-gc-navy/10 text-gc-navy dark:bg-gc-navy-light/15 dark:text-gc-navy-light">
          <Icon className="size-4.5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-text-primary">{localize(meta.nameKey)}</h3>
          <p className="mt-0.5 max-w-2xl text-sm leading-5 text-text-secondary">
            {localize(meta.descriptionKey)}
          </p>
          {connection.reason ? (
            <p className="mt-1 text-xs font-medium text-red-800 dark:text-red-200">
              {localize(REASON_KEYS[connection.reason])}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 pl-12 sm:justify-end sm:pl-0">
        {connection.latencyMs != null ? (
          <span className="min-w-14 text-right text-xs tabular-nums text-text-secondary">
            {localize('com_ui_connections_latency', { latency: connection.latencyMs })}
          </span>
        ) : (
          <span className="min-w-14" aria-hidden="true" />
        )}
        <StatusBadge status={connection.status} />
      </div>
    </li>
  );
}

function LoadingRows() {
  return (
    <div className="animate-pulse px-6 py-2 motion-reduce:animate-none" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((item) => (
        <div
          key={item}
          className="flex items-center gap-4 border-t border-border-light py-5 first:border-0"
        >
          <div className="size-9 rounded-lg bg-surface-tertiary" />
          <div className="flex-1">
            <div className="h-3 w-36 rounded bg-surface-tertiary" />
            <div className="mt-2 h-2.5 max-w-md rounded bg-surface-secondary" />
          </div>
          <div className="h-7 w-36 rounded-full bg-surface-tertiary" />
        </div>
      ))}
    </div>
  );
}

export default function ConnectionStatusView() {
  const localize = useLocalize();
  const language = useRecoilValue(store.lang);
  const statusQuery = useConnectionStatusQuery();
  const data = statusQuery.data;
  const groupedConnections = useMemo(
    () =>
      GROUPS.map((group) => ({
        group,
        connections: data?.connections.filter((connection) => connection.group === group) ?? [],
      })),
    [data?.connections],
  );
  let content: ReactNode;

  if (statusQuery.isLoading) {
    content = <LoadingRows />;
  } else if (statusQuery.isError || !data) {
    content = (
      <div
        className="mx-4 my-8 rounded-lg border border-red-700 bg-red-50 px-5 py-6 text-red-950 dark:bg-red-950 dark:text-red-100 sm:mx-6"
        role="alert"
      >
        <h2 className="font-semibold">{localize('com_ui_connections_load_error')}</h2>
        <p className="mt-1 text-sm">{localize('com_ui_connections_load_error_description')}</p>
        <button
          type="button"
          onClick={() => statusQuery.refetch()}
          className="mt-4 rounded-md border border-red-800 px-3 py-2 text-sm font-semibold hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2 dark:border-red-200 dark:hover:bg-red-900 dark:focus-visible:ring-red-200"
        >
          {localize('com_ui_connections_try_again')}
        </button>
      </div>
    );
  } else {
    content = (
      <>
        <section
          className={cn(
            'grid gap-5 border-b px-5 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-8',
            data.status === 'operational'
              ? 'border-green-700 bg-green-50 dark:bg-green-950/40'
              : 'border-red-700 bg-red-50 dark:bg-red-950/40',
          )}
          aria-labelledby="connection-gate-heading"
        >
          <div className="flex items-start gap-3">
            {data.status === 'operational' ? (
              <CheckCircle2
                className="mt-0.5 size-6 shrink-0 text-green-800 dark:text-green-200"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="mt-0.5 size-6 shrink-0 text-red-800 dark:text-red-200"
                aria-hidden="true"
              />
            )}
            <div>
              <h2 id="connection-gate-heading" className="font-semibold text-text-primary">
                {localize(
                  data.status === 'operational'
                    ? 'com_ui_connections_operational'
                    : 'com_ui_connections_attention',
                )}
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                {localize(
                  data.status === 'operational'
                    ? 'com_ui_connections_operational_description'
                    : 'com_ui_connections_attention_description',
                )}
              </p>
            </div>
          </div>
          <dl className="bg-surface-primary/70 grid grid-cols-3 divide-x divide-border-medium rounded-lg border border-border-medium">
            {(['connected', 'failed', 'not_configured'] as const).map((state) => (
              <div key={state} className="min-w-20 px-3 py-2 text-center">
                <dt className="text-[11px] text-text-secondary">
                  {localize(STATUS_META[state].labelKey)}
                </dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums text-text-primary">
                  {data.summary[state]}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="divide-y divide-border-medium">
          {groupedConnections.map(({ group, connections }) => (
            <section key={group} aria-labelledby={`connection-group-${group}`}>
              <div className="bg-surface-secondary/60 px-4 py-3 sm:px-6">
                <h2
                  id={`connection-group-${group}`}
                  className="text-sm font-semibold text-text-primary"
                >
                  {localize(GROUP_KEYS[group])}
                </h2>
              </div>
              <ul>
                {connections.map((connection) => (
                  <ConnectionRow key={connection.id} connection={connection} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </>
    );
  }

  let announcement = '';
  if (statusQuery.isFetching) {
    announcement = localize('com_ui_connections_checking');
  } else if (data) {
    announcement = localize(
      data.status === 'operational'
        ? 'com_ui_connections_operational'
        : 'com_ui_connections_attention',
    );
  }

  return (
    <main className="flex h-screen w-full flex-col bg-surface-primary p-0 lg:p-2">
      <DashboardHeader title={localize('com_ui_connections_title')} />

      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden px-4 pb-4 pt-3">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary">
          <header className="border-b border-border-light px-5 py-5 sm:px-8 sm:py-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-text-primary">
                  {localize('com_ui_connections_title')}
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
                  {localize('com_ui_connections_description')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => statusQuery.refetch()}
                disabled={statusQuery.isFetching}
                className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg bg-gc-navy px-4 py-2 text-sm font-semibold text-white hover:bg-gc-navy-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 dark:bg-white dark:text-gc-navy dark:hover:bg-gray-100 dark:focus-visible:ring-white"
              >
                <RefreshCw
                  className={cn(
                    'size-4',
                    statusQuery.isFetching && 'animate-spin motion-reduce:animate-none',
                  )}
                  aria-hidden="true"
                />
                {statusQuery.isFetching
                  ? localize('com_ui_connections_checking')
                  : localize('com_ui_connections_refresh')}
              </button>
            </div>
            {data ? (
              <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-border-light pt-4 text-xs text-text-secondary">
                <div className="flex gap-1.5">
                  <dt>{localize('com_ui_connections_release')}:</dt>
                  <dd className="font-semibold text-text-primary">{data.release.version}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt>{localize('com_ui_connections_checked')}:</dt>
                  <dd className="font-medium tabular-nums text-text-primary">
                    {formatDateTime(data.checkedAt, language)}
                  </dd>
                </div>
              </dl>
            ) : null}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>
          <p className="border-t border-border-light px-5 py-3 text-xs leading-5 text-text-secondary sm:px-8">
            {localize('com_ui_connections_security_note')}
          </p>
        </div>
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </main>
  );
}
