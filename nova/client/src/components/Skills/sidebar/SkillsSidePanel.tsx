import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import { useParams } from 'react-router-dom';
import {
  SKILLS_LIBRARY_TOUR_ID,
  SKILLS_LIBRARY_ANCHORS,
  canOfferSkillsLibraryTour,
  consumeSkillsLibraryEntryIntent,
  subscribeSkillsLibraryEntryIntent,
} from '~/components/Tour/registry/skillsLibrary';
import { useSkillsInfiniteQuery } from '~/data-provider';
import {
  useDebounce,
  useHasAccess,
  useLocalize,
  useGetAgentsConfig,
  useAgentCapabilities,
} from '~/hooks';
import { useOnboardingTour } from '~/components/Tour';
import SkillListPanel from '../lists/SkillList';
import FilterSkills from './FilterSkills';
import { cn } from '~/utils';

interface SkillsSidePanelProps {
  className?: string;
}

export default function SkillsSidePanel({ className }: SkillsSidePanelProps) {
  const localize = useLocalize();
  const { skillId: activeSkillId } = useParams();
  const { offerTour } = useOnboardingTour();
  const hasUseAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const canCreate = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.CREATE,
  });
  const { agentsConfig } = useGetAgentsConfig();
  const { skillsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const [searchTerm, setSearchTerm] = useState('');
  const [deliberateEntry, setDeliberateEntry] = useState(consumeSkillsLibraryEntryIntent);
  const debouncedSearch = useDebounce(searchTerm, 250);
  const offeredRef = useRef(false);

  const listQuery = useSkillsInfiniteQuery({ search: debouncedSearch || undefined, limit: 50 });
  const skills = useMemo(
    () => listQuery.data?.pages.flatMap((page) => page.skills) ?? [],
    [listQuery.data?.pages],
  );
  const hasSelectedSkill = useMemo(
    () => activeSkillId != null && skills.some((skill) => skill._id === activeSkillId),
    [activeSkillId, skills],
  );

  useEffect(() => subscribeSkillsLibraryEntryIntent(() => setDeliberateEntry(true)), []);

  useEffect(() => {
    if (!deliberateEntry || offeredRef.current) {
      return;
    }

    const shouldOffer = canOfferSkillsLibraryTour({
      canCreate,
      hasAccessibleSkill: skills.length > 0,
      hasSelectedSkill,
      hasUseAccess,
      listReady: listQuery.isSuccess,
      skillsEnabled,
    });
    if (!shouldOffer) {
      return;
    }

    offeredRef.current = offerTour(SKILLS_LIBRARY_TOUR_ID);
  }, [
    canCreate,
    deliberateEntry,
    hasSelectedSkill,
    hasUseAccess,
    listQuery.isSuccess,
    offerTour,
    skills.length,
    skillsEnabled,
  ]);

  const handleScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      if (!listQuery.hasNextPage || listQuery.isFetchingNextPage) {
        return;
      }
      const element = event.currentTarget;
      const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
      if (remaining <= 48) {
        void listQuery.fetchNextPage();
      }
    },
    [listQuery],
  );

  return (
    <div
      data-tour-anchor={SKILLS_LIBRARY_ANCHORS.catalog}
      className={cn(
        'flex h-full w-full flex-col overflow-hidden border-r border-border-light',
        className,
      )}
    >
      <div className="flex-shrink-0 px-4 py-2">
        <FilterSkills
          searchTerm={searchTerm}
          onSearchChange={(event) => setSearchTerm(event.target.value)}
        />
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto px-4"
        onScroll={handleScroll}
        aria-label={localize('com_ui_skills')}
      >
        <SkillListPanel
          skills={skills}
          isLoading={listQuery.isLoading}
          activeSkillId={activeSkillId}
        />
        {listQuery.isFetchingNextPage && (
          <div className="flex h-8 items-center justify-center" role="status">
            <LoaderCircle className="size-4 animate-spin text-text-secondary" aria-hidden="true" />
            <span className="sr-only">{localize('com_ui_loading')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
