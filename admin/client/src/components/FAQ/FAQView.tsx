import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sidebar, useMediaQuery } from '@librechat/client';
import { useRecoilValue } from 'recoil';
import type { KeyboardEvent } from 'react';
import type { FAQCategory, FAQItem } from '~/content/faq';
import { DashboardHeader } from '~/components/ui';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { getFAQContent } from '~/content/faq';
import FAQNav from './FAQNav';
import FAQCategoryView from './FAQCategoryView';
import { FAQSearchBar, FAQCategoryCard, FAQContactBanner } from './components';
import store from '~/store';
import { cn } from '~/utils';
import { isProtectedBEnabled } from '~/utils/protectedB';

interface SearchResult {
  category: FAQCategory;
  items: FAQItem[];
}

export default function FAQView() {
  const localize = useLocalize();
  const langcode = useRecoilValue(store.lang);
  const { data: startupConfig } = useGetStartupConfig();
  const isSmallScreen = useMediaQuery('(max-width: 1024px)');
  const protectedBEnabled = isProtectedBEnabled(startupConfig);

  const content = useMemo(
    () =>
      getFAQContent({
        langcode,
        protectedBEnabled,
      }),
    [langcode, protectedBEnabled],
  );
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [panelVisible, setPanelVisible] = useState(!isSmallScreen);
  const openPanelRef = useRef<HTMLButtonElement>(null);
  const closePanelRef = useRef<HTMLButtonElement>(null);

  const activeCategory = useMemo(
    () =>
      activeCategoryId ? (content.categories.find((c) => c.id === activeCategoryId) ?? null) : null,
    [content.categories, activeCategoryId],
  );

  useEffect(() => {
    setPanelVisible(!isSmallScreen);
  }, [isSmallScreen]);

  useEffect(() => {
    if (activeCategoryId && !content.categories.some((c) => c.id === activeCategoryId)) {
      setActiveCategoryId(null);
    }
  }, [activeCategoryId, content.categories]);

  const togglePanel = useCallback(() => {
    setPanelVisible((prev) => {
      const next = !prev;
      requestAnimationFrame(() => {
        if (next) {
          closePanelRef.current?.focus();
        } else {
          openPanelRef.current?.focus();
        }
      });
      return next;
    });
  }, []);

  const handleOverlayKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'Spacebar' ||
        event.key === 'Escape'
      ) {
        event.preventDefault();
        togglePanel();
      }
    },
    [togglePanel],
  );

  const selectCategory = useCallback(
    (category: FAQCategory) => {
      setActiveCategoryId(category.id);
      setSearchTerm('');
      if (isSmallScreen) {
        setPanelVisible(false);
      }
    },
    [isSmallScreen],
  );

  const goToLanding = useCallback(() => {
    setActiveCategoryId(null);
    setSearchTerm('');
    if (isSmallScreen) {
      setPanelVisible(false);
    }
  }, [isSmallScreen]);

  const searchResults = useMemo<SearchResult[]>(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) {
      return [];
    }

    return content.categories
      .map((category) => {
        const matchingItems = category.items.filter(
          (item) =>
            item.question.toLowerCase().includes(term) || item.answer.toLowerCase().includes(term),
        );
        return matchingItems.length > 0 ? { category, items: matchingItems } : null;
      })
      .filter(Boolean) as SearchResult[];
  }, [content.categories, searchTerm]);

  const isSearching = searchTerm.trim().length > 0;
  const totalResults = searchResults.reduce((sum, r) => sum + r.items.length, 0);

  return (
    <div className="flex h-screen w-full flex-col bg-surface-primary p-0 lg:p-2">
      {/* Branded header */}
      <DashboardHeader
        title={content.title}
        sidebarToggle={
          isSmallScreen ? (
            <button
              ref={openPanelRef}
              type="button"
              onClick={togglePanel}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-light bg-surface-primary text-text-primary transition hover:bg-surface-hover"
              aria-label={localize('com_nav_open_sidebar')}
            >
              <Sidebar className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : undefined
        }
      />

      {/* Search bar */}
      <div className="mx-4 mt-3">
        <FAQSearchBar
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder={content.searchPlaceholder}
        />
      </div>

      {/* Body */}
      <div className="flex w-full flex-grow gap-3 overflow-hidden px-4 pb-4 pt-3">
        {/* Mobile overlay backdrop */}
        {isSmallScreen && panelVisible && (
          <div
            className="fixed inset-0 z-40 bg-black/40"
            onClick={togglePanel}
            onKeyDown={handleOverlayKeyDown}
            role="button"
            tabIndex={0}
            aria-label={localize('com_nav_toggle_sidebar')}
          />
        )}

        {/* Sidebar */}
        {(!isSmallScreen || panelVisible) && (
          <div
            className={cn(
              'transition-transform duration-300 ease-in-out',
              isSmallScreen
                ? 'fixed left-0 top-0 z-50 h-full w-[280px] bg-surface-primary p-4'
                : '',
            )}
          >
            <FAQNav
              categories={content.categories}
              activeCategoryId={activeCategoryId}
              onSelectCategory={selectCategory}
              onGoToLanding={goToLanding}
              onClose={isSmallScreen ? togglePanel : undefined}
              closePanelRef={closePanelRef}
            />
          </div>
        )}

        {/* Main content */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary">
          <div className="h-full overflow-y-auto p-4 lg:p-5">
            {isSearching && (
              <div>
                <p className="mb-4 text-sm text-text-secondary">
                  {totalResults > 0
                    ? `${totalResults} ${totalResults === 1 ? 'result' : 'results'}`
                    : content.noResultsMessage}
                </p>
                {searchResults.map((result) => (
                  <div key={result.category.id} className="mb-6">
                    <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                      {result.category.title}
                    </h2>
                    <div className="space-y-2">
                      {result.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveCategoryId(result.category.id);
                            setSearchTerm('');
                          }}
                          className="block w-full rounded-xl border border-border-light bg-surface-secondary p-4 text-left transition-colors hover:border-border-medium"
                        >
                          <h3 className="text-sm font-medium text-text-primary">{item.question}</h3>
                          <p className="mt-1 line-clamp-2 text-xs text-text-secondary">
                            {item.answer.replace(/\*\*/g, '').replace(/\n/g, ' ').slice(0, 120)}
                            {item.answer.length > 120 ? '\u2026' : ''}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!isSearching && activeCategory && (
              <FAQCategoryView category={activeCategory} onGoToLanding={goToLanding} />
            )}
            {!isSearching && !activeCategory && (
              <div>
                <div className="mb-6">
                  <h2 className="text-base font-semibold text-text-primary">{content.title}</h2>
                  <p className="mt-1 text-sm text-text-secondary">{content.subtitle}</p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {content.categories.map((category) => (
                    <FAQCategoryCard
                      key={category.id}
                      category={category}
                      onClick={() => selectCategory(category)}
                    />
                  ))}
                </div>

                <FAQContactBanner
                  title={content.contactTitle}
                  description={content.contactDescription}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
