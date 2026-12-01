import { useMemo } from 'react';
import { ExternalLink, Search, X } from 'lucide-react';

import type { FAQContent } from '~/content/faq';
import type { LearningHubContent } from '~/content/learning';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import { scrollLearningElementIntoView } from './learningScroll';
import {
  getCapabilityHref,
  getFAQHref,
  getLabHref,
  getLearningSectionHref,
  getModuleHref,
  getPathHref,
} from './learningNavigation';

export type LearningSearchResultKind =
  | 'path'
  | 'module'
  | 'lab'
  | 'capability'
  | 'faq'
  | 'update'
  | 'source';

export type LearningSearchResult = {
  id: string;
  kind: LearningSearchResultKind;
  title: string;
  description: string;
  href: string;
  external: boolean;
  searchText: string;
};

export type LearningSearchMetadata = {
  updatesTitle: string;
  updatesDescription: string;
  releaseNotesTitle: string;
  releaseNotesDescription: string;
};

const SEARCH_RESULTS_ID = 'learning-search-results';
const FIRST_SEARCH_RESULT_ID = 'learning-search-first-result';

const cleanMarkdown = (value: string) =>
  value
    .replace(/[*_`#>]/g, '')
    .replaceAll('[', '')
    .replaceAll(']', '')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();

export const buildLearningSearchIndex = (
  content: LearningHubContent,
  faqContent: FAQContent,
  metadata?: LearningSearchMetadata,
): LearningSearchResult[] => {
  const results: LearningSearchResult[] = [];

  for (const path of content.paths) {
    results.push({
      id: path.id,
      kind: 'path',
      title: path.title,
      description: path.summary,
      href: getPathHref(path.id),
      external: false,
      searchText: normalizeSearchText(
        `${path.title} ${path.summary} ${path.outcomes.join(' ')} ${path.roles.join(' ')}`,
      ),
    });
  }

  for (const module of content.modules) {
    results.push({
      id: module.id,
      kind: 'module',
      title: module.title,
      description: module.summary,
      href: getModuleHref(module.id),
      external: false,
      searchText: normalizeSearchText(
        `${module.title} ${module.summary} ${module.objectives.join(' ')} ${module.sections
          .map((section) => `${section.title} ${section.body}`)
          .join(' ')}`,
      ),
    });
  }

  for (const lab of content.labs) {
    results.push({
      id: lab.id,
      kind: 'lab',
      title: lab.title,
      description: lab.summary,
      href: getLabHref(lab.id),
      external: false,
      searchText: normalizeSearchText(
        `${lab.title} ${lab.summary} ${lab.objectives.join(' ')} ${lab.capabilities.join(' ')}`,
      ),
    });
  }

  for (const capability of Object.keys(content.labels.capabilityLabels)) {
    const typedCapability = capability as keyof typeof content.labels.capabilityLabels;
    const title = content.labels.capabilityLabels[typedCapability];
    const description = content.labels.capabilityDescriptions[typedCapability];
    results.push({
      id: capability,
      kind: 'capability',
      title,
      description,
      href: getCapabilityHref(typedCapability),
      external: false,
      searchText: normalizeSearchText(`${title} ${description} ${capability}`),
    });
  }

  for (const category of faqContent.categories) {
    for (const item of category.items) {
      const description = cleanMarkdown(item.answer);
      results.push({
        id: item.id,
        kind: 'faq',
        title: item.question,
        description,
        href: getFAQHref(category.id, item.id),
        external: false,
        searchText: normalizeSearchText(
          `${category.title} ${category.description} ${item.question} ${description} ${item.keywords.join(
            ' ',
          )} ${item.applicability.capabilities.join(' ')}`,
        ),
      });
    }
  }

  for (const source of content.sources) {
    results.push({
      id: source.id,
      kind: 'source',
      title: source.label,
      description: source.publisher,
      href: source.href,
      external: !source.href.startsWith('/') && !source.href.startsWith('#'),
      searchText: normalizeSearchText(
        `${source.label} ${source.publisher} ${source.kind} ${source.lastReviewedAt}`,
      ),
    });
  }

  if (metadata) {
    results.push(
      {
        id: 'learning-updates',
        kind: 'update',
        title: metadata.updatesTitle,
        description: metadata.updatesDescription,
        href: getLearningSectionHref('updates'),
        external: false,
        searchText: normalizeSearchText(
          `${metadata.updatesTitle} ${metadata.updatesDescription} ${content.contentVersion}`,
        ),
      },
      {
        id: 'product-release-notes',
        kind: 'update',
        title: metadata.releaseNotesTitle,
        description: metadata.releaseNotesDescription,
        href: '/d/release-notes',
        external: false,
        searchText: normalizeSearchText(
          `${metadata.releaseNotesTitle} ${metadata.releaseNotesDescription}`,
        ),
      },
    );
  }

  return results;
};

export const filterLearningSearchResults = (index: LearningSearchResult[], searchTerm: string) => {
  const normalizedTerm = normalizeSearchText(searchTerm.trim());
  if (!normalizedTerm) {
    return [];
  }

  return index
    .filter((result) => result.searchText.includes(normalizedTerm))
    .sort((left, right) => {
      const leftTitle = normalizeSearchText(left.title);
      const rightTitle = normalizeSearchText(right.title);
      const scoreTitle = (title: string) => {
        if (title === normalizedTerm) {
          return 0;
        }
        return title.startsWith(normalizedTerm) ? 1 : 2;
      };
      const leftScore = scoreTitle(leftTitle);
      const rightScore = scoreTitle(rightTitle);
      return leftScore - rightScore || left.title.localeCompare(right.title);
    });
};

const kindLabelKeys = {
  path: 'com_ui_learning_search_type_path',
  module: 'com_ui_learning_search_type_module',
  lab: 'com_ui_learning_search_type_lab',
  capability: 'com_ui_learning_search_type_capability',
  faq: 'com_ui_learning_search_type_faq',
  update: 'com_ui_learning_search_type_update',
  source: 'com_ui_learning_search_type_source',
} as const;

export function LearningHubSearchInput({
  value,
  onChange,
  placeholder,
  resultCount = 0,
  onOpenFirstResult,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  resultCount?: number;
  onOpenFirstResult?: () => void;
}) {
  const localize = useLocalize();
  const hasResults = value.trim().length > 0 && resultCount > 0;

  const focusFirstResult = (): void => {
    const result = document.getElementById(FIRST_SEARCH_RESULT_ID);
    if (!result) {
      return;
    }
    result.focus({ preventScroll: true });
    scrollLearningElementIntoView(result, { behavior: 'auto', block: 'nearest' });
  };

  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && hasResults) {
            event.preventDefault();
            focusFirstResult();
          }
          if (event.key === 'Enter' && hasResults) {
            event.preventDefault();
            onOpenFirstResult?.();
          }
          if (event.key === 'Escape' && value.length > 0) {
            event.preventDefault();
            onChange('');
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-controls={value.trim().length > 0 ? SEARCH_RESULTS_ID : undefined}
        aria-describedby={value.trim().length > 0 ? 'learning-search-status' : undefined}
        className="h-11 w-full rounded-xl border border-border-light bg-surface-primary pl-10 pr-10 text-sm text-text-primary outline-none transition focus:border-border-medium focus:ring-2 focus:ring-gc-navy/15 dark:focus:ring-gc-navy-light/20"
      />
      {value.length > 0 && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
          aria-label={localize('com_ui_clear')}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      <span id="learning-search-status" role="status" aria-live="polite" className="sr-only">
        {value.trim().length > 0 && (
          <>
            {resultCount} {localize('com_ui_learning_search_result_count')}.{' '}
            {hasResults && localize('com_ui_learning_search_keyboard_hint')}
          </>
        )}
      </span>
    </div>
  );
}

export function LearningSearchResults({
  results,
  searchTerm,
  onOpenResult,
}: {
  results: LearningSearchResult[];
  searchTerm: string;
  onOpenResult: (result: LearningSearchResult) => void;
}) {
  const localize = useLocalize();
  const groupedResults = useMemo(() => {
    const groups = new Map<LearningSearchResultKind, LearningSearchResult[]>();
    for (const result of results) {
      groups.set(result.kind, [...(groups.get(result.kind) ?? []), result]);
    }
    return groups;
  }, [results]);

  return (
    <section
      id={SEARCH_RESULTS_ID}
      aria-labelledby="learning-search-results-title"
      className="mx-auto w-full max-w-4xl"
    >
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-border-light pb-4">
        <div>
          <h2
            id="learning-search-results-title"
            className="text-xl font-semibold text-text-primary"
          >
            {localize('com_ui_learning_search_results')}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {results.length} {localize('com_ui_learning_search_result_count')}
          </p>
        </div>
        <span className="max-w-64 truncate text-sm text-text-secondary">“{searchTerm}”</span>
      </div>

      {results.length === 0 && (
        <div className="rounded-xl border border-dashed border-border-medium px-5 py-10 text-center">
          <Search className="mx-auto h-5 w-5 text-text-secondary" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-text-primary">
            {localize('com_ui_learning_search_no_results')}
          </p>
          <p className="mt-1 text-sm text-text-secondary">
            {localize('com_ui_learning_search_no_results_help')}
          </p>
        </div>
      )}

      <div className="space-y-7">
        {Array.from(groupedResults.entries()).map(([kind, kindResults]) => (
          <div key={kind}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize(kindLabelKeys[kind])}
            </h3>
            <div className="divide-y divide-border-light border-y border-border-light">
              {kindResults.map((result) => (
                <button
                  key={`${result.kind}:${result.id}`}
                  id={result === results[0] ? FIRST_SEARCH_RESULT_ID : undefined}
                  type="button"
                  onClick={() => onOpenResult(result)}
                  className={cn(
                    'group flex w-full items-start justify-between gap-4 px-1 py-4 text-left',
                    'transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy',
                  )}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                      {result.title}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-sm leading-5 text-text-secondary">
                      {result.description}
                    </span>
                  </span>
                  {result.external && (
                    <ExternalLink
                      className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
