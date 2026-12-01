import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Search, ShieldCheck, Sparkles } from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Spinner,
  Switch,
  Textarea,
  useToastContext,
} from '@librechat/client';
import type {
  TAdminWebServicesResponse,
  TAdminDeepResearchSettings,
  TAdminProtectedBResearchSettings,
  TAdminWebSearchSettings,
} from 'librechat-data-provider';
import { useAdminUpdateWebServicesMutation, useGetAdminWebServicesQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { cn } from '~/utils';

type Preset = TAdminDeepResearchSettings['qualityPreset'];
type WebSearchMode = TAdminWebSearchSettings['defaultMode'];
type SourceProfile = TAdminWebSearchSettings['sourceProfile'];
type DeepResearchMode = TAdminDeepResearchSettings['defaultMode'];

const REPORT_DEPTH_BY_MODE: Record<
  DeepResearchMode,
  TAdminDeepResearchSettings['defaultReportDepth']
> = {
  lite: 'brief',
  default: 'standard',
  full: 'deep',
};

const PRESET_VALUES: Record<
  Preset,
  Pick<
    TAdminDeepResearchSettings,
    'maxSearchQueries' | 'searchResultsPerQuery' | 'maxCandidateSources' | 'maxFinalSources'
  >
> = {
  conservative: {
    maxSearchQueries: 4,
    searchResultsPerQuery: 8,
    maxCandidateSources: 25,
    maxFinalSources: 10,
  },
  balanced: {
    maxSearchQueries: 8,
    searchResultsPerQuery: 10,
    maxCandidateSources: 50,
    maxFinalSources: 20,
  },
  comprehensive: {
    maxSearchQueries: 12,
    searchResultsPerQuery: 10,
    maxCandidateSources: 80,
    maxFinalSources: 30,
  },
};

const selectClassName =
  'h-10 rounded-md border border-border-light bg-surface-primary px-3 text-sm text-text-primary outline-none focus:border-gc-blue focus:ring-2 focus:ring-gc-blue/20';

const PRODUCTION_WEB_SEARCH_PROVIDER: TAdminWebSearchSettings['searchProvider'] =
  'azure_web_search';
const PRODUCTION_DEEP_RESEARCH_PROVIDER: TAdminDeepResearchSettings['defaultSearchProvider'] =
  'azure_deep_research';

const WARNING_LABEL_KEYS: Record<string, TranslationKeys> = {
  azure_web_search_missing: 'com_ui_admin_ai_capabilities_warning_azure_web_search_missing',
  azure_deep_research_missing: 'com_ui_admin_ai_capabilities_warning_azure_deep_research_missing',
  azure_deep_research_deployment_missing:
    'com_ui_admin_ai_capabilities_warning_azure_deep_research_deployment_missing',
  protected_b_research_azure_missing:
    'com_ui_admin_ai_capabilities_warning_protected_b_research_azure_missing',
};

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
        ok
          ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
      )}
    >
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

function getStatusLabel(
  ok: boolean,
  positiveKey: TranslationKeys,
  negativeKey: TranslationKeys,
  localize: (key: TranslationKeys) => string,
) {
  return localize(ok ? positiveKey : negativeKey);
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Label className="text-sm font-medium text-text-primary">{label}</Label>
      {children}
      {hint ? <p className="text-xs text-text-secondary">{hint}</p> : null}
    </div>
  );
}

function formatDomainList(domains: string[] | undefined) {
  return (domains ?? []).join('\n');
}

function parseDomainList(value: string) {
  return value
    .split(/[\n,]+/)
    .map((domain) => domain.trim())
    .filter(Boolean);
}

function DomainListField({
  label,
  hint,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  placeholder: string;
  value: string[];
  onChange: (value: string[]) => void;
}) {
  return (
    <Field label={label} hint={hint}>
      <Textarea
        className="focus:border-gc-blue focus:ring-gc-blue/20 min-h-[96px] resize-y border-border-light bg-surface-primary"
        value={formatDomainList(value)}
        onChange={(event) => onChange(parseDomainList(event.target.value))}
        placeholder={placeholder}
        aria-label={label}
      />
    </Field>
  );
}

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border-light bg-surface-primary p-5">
      <div className="mb-5 flex items-start gap-3">
        <div className="rounded-lg bg-surface-secondary p-2 text-text-primary">{icon}</div>
        <div>
          <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
          <p className="mt-1 text-sm text-text-secondary">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function getInitialWebSearch(data?: TAdminWebServicesResponse): TAdminWebSearchSettings | null {
  const webSearch = data?.webSearch;
  if (!webSearch) {
    return null;
  }

  return {
    ...webSearch,
    searchProvider: PRODUCTION_WEB_SEARCH_PROVIDER,
    allowedDomains: webSearch.allowedDomains ?? [],
    blockedDomains: webSearch.blockedDomains ?? [],
    providerFallbackEnabled: false,
    searxngSnippetOnly: false,
  };
}

function getInitialDeepResearch(
  data?: TAdminWebServicesResponse,
): TAdminDeepResearchSettings | null {
  const deepResearch = data?.deepResearch;
  if (!deepResearch) {
    return null;
  }

  return {
    ...deepResearch,
    defaultSearchProvider: PRODUCTION_DEEP_RESEARCH_PROVIDER,
    allowedDomains: deepResearch.allowedDomains ?? [],
    blockedDomains: deepResearch.blockedDomains ?? [],
  };
}

function getInitialProtectedBResearch(
  data?: TAdminWebServicesResponse,
): TAdminProtectedBResearchSettings | null {
  return data?.protectedBResearch ?? null;
}

export default function AdminCenterWebServices() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const query = useGetAdminWebServicesQuery();
  const updateMutation = useAdminUpdateWebServicesMutation();
  const [webSearch, setWebSearch] = useState<TAdminWebSearchSettings | null>(null);
  const [deepResearch, setDeepResearch] = useState<TAdminDeepResearchSettings | null>(null);
  const [protectedBResearch, setProtectedBResearch] =
    useState<TAdminProtectedBResearchSettings | null>(null);

  useEffect(() => {
    const initialWebSearch = getInitialWebSearch(query.data);
    const initialDeepResearch = getInitialDeepResearch(query.data);
    const initialProtectedBResearch = getInitialProtectedBResearch(query.data);
    if (initialWebSearch) {
      setWebSearch(initialWebSearch);
    }
    if (initialDeepResearch) {
      setDeepResearch(initialDeepResearch);
    }
    if (initialProtectedBResearch) {
      setProtectedBResearch(initialProtectedBResearch);
    }
  }, [query.data]);

  const warnings = useMemo(() => query.data?.status.warnings ?? [], [query.data?.status.warnings]);
  const isDirty = useMemo(() => {
    if (!query.data || !webSearch || !deepResearch || !protectedBResearch) {
      return false;
    }

    return (
      JSON.stringify(query.data.webSearch) !== JSON.stringify(webSearch) ||
      JSON.stringify(query.data.deepResearch) !== JSON.stringify(deepResearch) ||
      JSON.stringify(query.data.protectedBResearch) !== JSON.stringify(protectedBResearch)
    );
  }, [deepResearch, protectedBResearch, query.data, webSearch]);

  const setWebField = <K extends keyof TAdminWebSearchSettings>(
    key: K,
    value: TAdminWebSearchSettings[K],
  ) => {
    setWebSearch((current) => (current == null ? current : { ...current, [key]: value }));
  };

  const setDeepField = <K extends keyof TAdminDeepResearchSettings>(
    key: K,
    value: TAdminDeepResearchSettings[K],
  ) => {
    setDeepResearch((current) => (current == null ? current : { ...current, [key]: value }));
  };

  const setProtectedBResearchField = <K extends keyof TAdminProtectedBResearchSettings>(
    key: K,
    value: TAdminProtectedBResearchSettings[K],
  ) => {
    setProtectedBResearch((current) => (current == null ? current : { ...current, [key]: value }));
  };

  const applyPreset = (preset: Preset) => {
    setDeepResearch((current) =>
      current == null
        ? current
        : {
            ...current,
            qualityPreset: preset,
            ...PRESET_VALUES[preset],
          },
    );
  };

  const applyDeepMode = (mode: DeepResearchMode) => {
    setDeepResearch((current) =>
      current == null
        ? current
        : {
            ...current,
            defaultMode: mode,
            defaultReportDepth: REPORT_DEPTH_BY_MODE[mode],
          },
    );
  };

  const save = () => {
    if (!webSearch || !deepResearch || !protectedBResearch) {
      return;
    }

    updateMutation.mutate(
      { webSearch, deepResearch, protectedBResearch },
      {
        onSuccess: () => {
          showToast({
            message: localize('com_ui_admin_ai_capabilities_save_success'),
            status: 'success',
          });
        },
        onError: (error) => {
          showToast({
            message:
              error instanceof Error
                ? error.message
                : localize('com_ui_admin_ai_capabilities_save_error'),
            status: 'error',
          });
        },
      },
    );
  };

  const data = query.data;

  if (query.isLoading || !data || !webSearch || !deepResearch || !protectedBResearch) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="text-text-primary" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">
            {localize('com_ui_admin_ai_capabilities')}
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-text-secondary">
            {localize('com_ui_admin_ai_capabilities_description')}
          </p>
        </div>
        <Button onClick={save} disabled={!isDirty || updateMutation.isLoading}>
          {updateMutation.isLoading
            ? localize('com_ui_saving')
            : localize('com_ui_admin_ai_capabilities_save')}
        </Button>
      </div>

      {warnings.length > 0 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">{localize('com_ui_admin_ai_capabilities_warnings')}</p>
              <ul className="mt-1 list-disc pl-4">
                {warnings.map((warning) => (
                  <li key={warning}>
                    {localize(
                      WARNING_LABEL_KEYS[warning] ?? 'com_ui_admin_ai_capabilities_save_error',
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      <Section
        icon={<Search className="h-5 w-5" aria-hidden="true" />}
        title={localize('com_ui_admin_ai_capabilities_web_search')}
        description={localize('com_ui_admin_ai_capabilities_web_search_description')}
      >
        <div className="mb-5 flex flex-wrap gap-2">
          <StatusPill
            ok={data.status.azureWebSearchConfigured}
            label={getStatusLabel(
              data.status.azureWebSearchConfigured,
              'com_ui_admin_ai_capabilities_status_azure_configured',
              'com_ui_admin_ai_capabilities_status_azure_missing',
              localize,
            )}
          />
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border-light p-4">
            <div>
              <p className="text-sm font-medium text-text-primary">
                {localize('com_ui_admin_ai_capabilities_web_enabled')}
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_admin_ai_capabilities_web_enabled_hint')}
              </p>
            </div>
            <Switch
              checked={webSearch.enabled}
              onCheckedChange={(checked) => setWebField('enabled', checked)}
              aria-label={localize('com_ui_admin_ai_capabilities_web_enabled')}
            />
          </div>

          <Field label={localize('com_ui_admin_ai_capabilities_web_provider')}>
            <select className={selectClassName} value={webSearch.searchProvider} disabled>
              <option value="azure_web_search">
                {localize('com_ui_admin_ai_capabilities_provider_azure_web_search')}
              </option>
            </select>
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_web_mode')}>
            <select
              className={selectClassName}
              value={webSearch.defaultMode}
              onChange={(event) => setWebField('defaultMode', event.target.value as WebSearchMode)}
            >
              <option value="lite">{localize('com_ui_admin_ai_capabilities_mode_lite')}</option>
              <option value="default">
                {localize('com_ui_admin_ai_capabilities_mode_default')}
              </option>
              <option value="advanced">
                {localize('com_ui_admin_ai_capabilities_mode_advanced')}
              </option>
            </select>
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_source_profile')}>
            <select
              className={selectClassName}
              value={webSearch.sourceProfile}
              onChange={(event) =>
                setWebField('sourceProfile', event.target.value as SourceProfile)
              }
            >
              <option value="canada_first">
                {localize('com_ui_admin_ai_capabilities_source_profile_canada_first')}
              </option>
              <option value="broad">
                {localize('com_ui_admin_ai_capabilities_source_profile_broad')}
              </option>
            </select>
          </Field>

          <div className="grid gap-5 md:col-span-2 md:grid-cols-2">
            <DomainListField
              label={localize('com_ui_admin_ai_capabilities_allowed_domains')}
              hint={localize('com_ui_admin_ai_capabilities_allowed_domains_hint')}
              placeholder={['canada.ca', 'gc.ca', 'statcan.gc.ca'].join('\n')}
              value={webSearch.allowedDomains}
              onChange={(value) => setWebField('allowedDomains', value)}
            />
            <DomainListField
              label={localize('com_ui_admin_ai_capabilities_blocked_domains')}
              hint={localize('com_ui_admin_ai_capabilities_blocked_domains_hint')}
              placeholder={['facebook.com', 'x.com', 'reddit.com'].join('\n')}
              value={webSearch.blockedDomains}
              onChange={(value) => setWebField('blockedDomains', value)}
            />
          </div>

          <div className="bg-surface-secondary/40 rounded-lg border border-border-light p-4 md:col-span-2">
            <p className="text-sm font-medium text-text-primary">
              {localize('com_ui_admin_ai_capabilities_azure_web_controls')}
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_admin_ai_capabilities_azure_web_controls_hint')}
            </p>
          </div>
        </div>
      </Section>

      <Section
        icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
        title={localize('com_ui_admin_ai_capabilities_source_analysis')}
        description={localize('com_ui_admin_ai_capabilities_source_analysis_description')}
      >
        <div className="mb-5 flex flex-wrap gap-2">
          <StatusPill
            ok={data.status.protectedBResearchAllowed}
            label={getStatusLabel(
              data.status.protectedBResearchAllowed,
              'com_ui_admin_ai_capabilities_status_source_analysis_ready',
              'com_ui_admin_ai_capabilities_status_source_analysis_blocked',
              localize,
            )}
          />
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border-light p-4">
            <div>
              <p className="text-sm font-medium text-text-primary">
                {localize('com_ui_admin_ai_capabilities_source_analysis_enabled')}
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_admin_ai_capabilities_source_analysis_enabled_hint')}
              </p>
            </div>
            <Switch
              checked={protectedBResearch.enabled}
              onCheckedChange={(checked) => setProtectedBResearchField('enabled', checked)}
              aria-label={localize('com_ui_admin_ai_capabilities_source_analysis_enabled')}
            />
          </div>
        </div>
      </Section>

      <Section
        icon={<Sparkles className="h-5 w-5" aria-hidden="true" />}
        title={localize('com_ui_admin_ai_capabilities_deep_research')}
        description={localize('com_ui_admin_ai_capabilities_deep_research_description')}
      >
        <div className="mb-5 flex flex-wrap gap-2">
          <StatusPill
            ok={data.status.azureDeepResearchConfigured}
            label={getStatusLabel(
              data.status.azureDeepResearchConfigured,
              'com_ui_admin_ai_capabilities_status_azure_deep_research',
              'com_ui_admin_ai_capabilities_status_azure_deep_research_missing',
              localize,
            )}
          />
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border-light p-4">
            <div>
              <p className="text-sm font-medium text-text-primary">
                {localize('com_ui_admin_ai_capabilities_deep_enabled')}
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_admin_ai_capabilities_deep_enabled_hint')}
              </p>
            </div>
            <Switch
              checked={deepResearch.enabled}
              onCheckedChange={(checked) => setDeepField('enabled', checked)}
              aria-label={localize('com_ui_admin_ai_capabilities_deep_enabled')}
            />
          </div>

          <Field label={localize('com_ui_admin_ai_capabilities_deep_provider')}>
            <select className={selectClassName} value={deepResearch.defaultSearchProvider} disabled>
              <option value="azure_deep_research">
                {localize('com_ui_admin_ai_capabilities_provider_azure_deep_research')}
              </option>
            </select>
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_deep_mode')}>
            <select
              className={selectClassName}
              value={deepResearch.defaultMode}
              onChange={(event) => applyDeepMode(event.target.value as DeepResearchMode)}
            >
              <option value="lite">{localize('com_ui_admin_ai_capabilities_mode_lite')}</option>
              <option value="default">
                {localize('com_ui_admin_ai_capabilities_mode_default')}
              </option>
              <option value="full">{localize('com_ui_admin_ai_capabilities_mode_full')}</option>
            </select>
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_source_profile')}>
            <select
              className={selectClassName}
              value={deepResearch.sourceProfile}
              onChange={(event) =>
                setDeepField('sourceProfile', event.target.value as SourceProfile)
              }
            >
              <option value="canada_first">
                {localize('com_ui_admin_ai_capabilities_source_profile_canada_first')}
              </option>
              <option value="broad">
                {localize('com_ui_admin_ai_capabilities_source_profile_broad')}
              </option>
            </select>
          </Field>

          <div className="grid gap-5 md:col-span-2 md:grid-cols-2">
            <DomainListField
              label={localize('com_ui_admin_ai_capabilities_allowed_domains')}
              hint={localize('com_ui_admin_ai_capabilities_allowed_domains_hint')}
              placeholder={['canada.ca', 'gc.ca', 'statcan.gc.ca'].join('\n')}
              value={deepResearch.allowedDomains}
              onChange={(value) => setDeepField('allowedDomains', value)}
            />
            <DomainListField
              label={localize('com_ui_admin_ai_capabilities_blocked_domains')}
              hint={localize('com_ui_admin_ai_capabilities_blocked_domains_hint')}
              placeholder={['facebook.com', 'x.com', 'reddit.com'].join('\n')}
              value={deepResearch.blockedDomains}
              onChange={(value) => setDeepField('blockedDomains', value)}
            />
          </div>

          <Field label={localize('com_ui_admin_ai_capabilities_quality_preset')}>
            <select
              className={selectClassName}
              value={deepResearch.qualityPreset}
              onChange={(event) => applyPreset(event.target.value as Preset)}
            >
              <option value="conservative">
                {localize('com_ui_admin_ai_capabilities_preset_conservative')}
              </option>
              <option value="balanced">
                {localize('com_ui_admin_ai_capabilities_preset_balanced')}
              </option>
              <option value="comprehensive">
                {localize('com_ui_admin_ai_capabilities_preset_comprehensive')}
              </option>
            </select>
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_max_queries')}>
            <Input
              type="number"
              min={1}
              max={20}
              value={deepResearch.maxSearchQueries}
              onChange={(event) => setDeepField('maxSearchQueries', Number(event.target.value))}
            />
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_results_per_query')}>
            <Input
              type="number"
              min={1}
              max={20}
              value={deepResearch.searchResultsPerQuery}
              onChange={(event) =>
                setDeepField('searchResultsPerQuery', Number(event.target.value))
              }
            />
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_max_candidates')}>
            <Input
              type="number"
              min={1}
              max={200}
              value={deepResearch.maxCandidateSources}
              onChange={(event) => setDeepField('maxCandidateSources', Number(event.target.value))}
            />
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_max_final_sources')}>
            <Input
              type="number"
              min={1}
              max={100}
              value={deepResearch.maxFinalSources}
              onChange={(event) => setDeepField('maxFinalSources', Number(event.target.value))}
            />
          </Field>

          <Field label={localize('com_ui_admin_ai_capabilities_request_timeout')}>
            <Input
              type="number"
              min={60000}
              max={1800000}
              step={30000}
              value={deepResearch.requestTimeoutMs}
              onChange={(event) => setDeepField('requestTimeoutMs', Number(event.target.value))}
            />
          </Field>
        </div>
      </Section>
    </div>
  );
}
