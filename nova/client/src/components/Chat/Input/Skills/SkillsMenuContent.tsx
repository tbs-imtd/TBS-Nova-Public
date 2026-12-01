import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, LoaderCircle } from 'lucide-react';
import type { TSkillSummary } from 'librechat-data-provider';
import { useSkillsInfiniteQuery } from '~/data-provider';
import { useAuthContext, useLocalize, useSkillActiveState } from '~/hooks';
import SkillOfficialBadge from '~/components/Skills/display/SkillOfficialBadge';
import { cn } from '~/utils';

const PAGE_SIZE = 50;
const LOAD_MORE_THRESHOLD = 48;

interface SkillsMenuContentProps {
  agentSkillIds?: string[];
}

interface SkillsMenuSectionProps {
  titleKey: 'com_ui_my_skills' | 'com_ui_shared_with_me' | 'com_ui_official_skills';
  skills: TSkillSummary[];
  isActive: (skill: Pick<TSkillSummary, '_id' | 'author'>) => boolean;
  canToggle: boolean;
  onToggle: (skill: TSkillSummary) => void;
  defaultOpen?: boolean;
}

function SkillsMenuSection({
  titleKey,
  skills,
  isActive,
  canToggle,
  onToggle,
  defaultOpen = true,
}: SkillsMenuSectionProps) {
  const localize = useLocalize();
  const [sectionOpen, setSectionOpen] = useState(defaultOpen);

  if (skills.length === 0) {
    return null;
  }

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setSectionOpen((prev) => !prev);
        }}
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] font-medium text-text-secondary outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring-primary"
        aria-expanded={sectionOpen}
      >
        <ChevronRight
          className={cn(
            'size-3 shrink-0 transition-transform duration-200',
            sectionOpen && 'rotate-90',
          )}
          aria-hidden="true"
        />
        <span>{localize(titleKey)}</span>
      </button>

      {sectionOpen &&
        skills.map((skill) => {
          const active = isActive(skill);
          const name = skill.displayTitle ?? skill.name;
          return (
            <button
              key={skill._id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={active}
              aria-label={name}
              disabled={!canToggle}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onToggle(skill);
              }}
              className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-text-primary outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded border border-border-medium',
                  active && 'border-gc-navy bg-gc-navy text-white dark:border-gc-navy-light',
                )}
                aria-hidden="true"
              >
                {active && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1 truncate" title={name}>
                {name}
              </span>
              <SkillOfficialBadge source={skill.source} />
            </button>
          );
        })}
    </div>
  );
}

export default function SkillsMenuContent({ agentSkillIds }: SkillsMenuContentProps) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const listRef = useRef<HTMLDivElement>(null);
  const { isActive, toggle, canToggle } = useSkillActiveState();
  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useSkillsInfiniteQuery({ limit: PAGE_SIZE });
  const paginationBlockedRef = useRef(false);

  useEffect(() => {
    if (isError) {
      paginationBlockedRef.current = true;
    }
  }, [isError]);

  const skills = useMemo(() => {
    if (agentSkillIds?.length === 0) {
      return [];
    }
    const agentSkillSet = agentSkillIds ? new Set(agentSkillIds) : null;
    const result: TSkillSummary[] = [];
    for (const page of data?.pages ?? []) {
      for (const skill of page.skills) {
        if (!agentSkillSet || agentSkillSet.has(skill._id)) {
          result.push(skill);
        }
      }
    }
    return result;
  }, [agentSkillIds, data?.pages]);

  const { mySkills, sharedSkills, officialSkills } = useMemo(() => {
    const mine: TSkillSummary[] = [];
    const shared: TSkillSummary[] = [];
    const official: TSkillSummary[] = [];
    for (const skill of skills) {
      if (skill.source === 'deployment') {
        official.push(skill);
      } else if (skill.author === user?.id) {
        mine.push(skill);
      } else {
        shared.push(skill);
      }
    }
    return { mySkills: mine, sharedSkills: shared, officialSkills: official };
  }, [skills, user?.id]);

  const fetchMore = useCallback(() => {
    if (paginationBlockedRef.current || isError || !hasNextPage || isFetchingNextPage) {
      return;
    }
    void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isError, isFetchingNextPage]);

  const handleScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
      if (remaining <= LOAD_MORE_THRESHOLD) {
        fetchMore();
      }
    },
    [fetchMore],
  );

  useEffect(() => {
    if (skills.length === 0) {
      fetchMore();
      return;
    }

    const element = listRef.current;
    if (!element || element.clientHeight === 0 || element.scrollHeight > element.clientHeight) {
      return;
    }
    fetchMore();
  }, [fetchMore, skills.length]);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {isLoading && skills.length === 0 && (
        <div className="flex h-16 items-center justify-center" role="status">
          <LoaderCircle className="size-4 animate-spin text-text-secondary" aria-hidden="true" />
          <span className="sr-only">{localize('com_ui_loading')}</span>
        </div>
      )}

      {isError && skills.length === 0 && (
        <p className="px-2 py-3 text-center text-xs text-text-secondary" role="alert">
          {localize('com_ui_skills_load_error')}
        </p>
      )}

      {!isLoading && !isError && skills.length === 0 && (hasNextPage || isFetchingNextPage) && (
        <div className="flex h-16 items-center justify-center" role="status">
          <LoaderCircle className="size-4 animate-spin text-text-secondary" aria-hidden="true" />
          <span className="sr-only">{localize('com_ui_loading')}</span>
        </div>
      )}

      {!isLoading && !isError && skills.length === 0 && !hasNextPage && !isFetchingNextPage && (
        <p className="px-2 py-3 text-center text-xs text-text-secondary">
          {localize('com_ui_skills_empty')}
        </p>
      )}

      {skills.length > 0 && (
        <div
          ref={listRef}
          className="flex max-h-60 min-w-0 flex-col gap-1.5 overflow-y-auto"
          onScroll={handleScroll}
          aria-label={localize('com_ui_skills')}
        >
          <SkillsMenuSection
            titleKey="com_ui_my_skills"
            skills={mySkills}
            isActive={isActive}
            canToggle={canToggle}
            onToggle={toggle}
          />
          <SkillsMenuSection
            titleKey="com_ui_shared_with_me"
            skills={sharedSkills}
            isActive={isActive}
            canToggle={canToggle}
            onToggle={toggle}
          />
          <SkillsMenuSection
            titleKey="com_ui_official_skills"
            skills={officialSkills}
            isActive={isActive}
            canToggle={canToggle}
            onToggle={toggle}
          />
          {isFetchingNextPage && (
            <div className="flex h-8 shrink-0 items-center justify-center" role="status">
              <LoaderCircle
                className="size-4 animate-spin text-text-secondary"
                aria-hidden="true"
              />
              <span className="sr-only">{localize('com_ui_loading')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
