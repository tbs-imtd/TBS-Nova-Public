import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Skeleton } from '@librechat/client';
import type { TSkillSummary } from 'librechat-data-provider';
import { SKILLS_LIBRARY_ANCHORS } from '~/components/Tour/registry/skillsLibrary';
import { useAuthContext, useLocalize, useSkillActiveState } from '~/hooks';
import SkillListItem from './SkillListItem';
import { cn } from '~/utils';

interface SkillListProps {
  skills: TSkillSummary[];
  isLoading: boolean;
  activeSkillId?: string;
}

interface SkillSectionProps {
  titleKey: 'com_ui_my_skills' | 'com_ui_shared_with_me' | 'com_ui_official_skills';
  skills: TSkillSummary[];
  emptyLabel: string;
  activeSkillId?: string;
  activeFile: string | null;
  expandedSkillId: string | null;
  isSkillEnabled: (skill: Pick<TSkillSummary, '_id' | 'author'>) => boolean;
  onToggleExpand: (id: string) => void;
  defaultOpen?: boolean;
}

function SkillSection({
  titleKey,
  skills,
  emptyLabel,
  activeSkillId,
  activeFile,
  expandedSkillId,
  isSkillEnabled,
  onToggleExpand,
  defaultOpen = true,
}: SkillSectionProps) {
  const localize = useLocalize();
  const [sectionOpen, setSectionOpen] = useState(defaultOpen);

  return (
    <div className="flex flex-col gap-px">
      <div className="flex items-center justify-between px-2 pb-2">
        <button
          type="button"
          onClick={() => setSectionOpen((prev) => !prev)}
          className="flex cursor-pointer items-center gap-1.5"
          aria-expanded={sectionOpen}
        >
          <ChevronRight
            className={cn(
              'size-3 shrink-0 text-text-secondary transition-transform duration-200',
              sectionOpen && 'rotate-90',
            )}
            aria-hidden="true"
          />
          <span className="text-xs text-text-secondary">{localize(titleKey)}</span>
        </button>
      </div>

      {sectionOpen && (
        <div className="flex flex-col gap-px">
          {skills.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-text-secondary">{emptyLabel}</p>
          ) : (
            skills.map((skill) => (
              <SkillListItem
                key={skill._id}
                skill={skill}
                isActive={skill._id === activeSkillId}
                isEnabled={isSkillEnabled(skill)}
                isExpanded={skill._id === expandedSkillId}
                activeFile={skill._id === activeSkillId ? activeFile : null}
                onToggleExpand={onToggleExpand}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Collapsible skill list split by ownership and deployment source. */
export default function SkillList({ skills, isLoading, activeSkillId }: SkillListProps) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const { isActive: isSkillEnabled } = useSkillActiveState();
  const [searchParams] = useSearchParams();
  const activeFile = searchParams.get('file');
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(activeSkillId ?? null);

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

  const onToggleExpand = (id: string) => {
    setExpandedSkillId((prev) => (prev === id ? null : id));
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2 px-2 pt-2">
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
      </div>
    );
  }

  const emptyLabel = localize('com_ui_skills_empty');

  return (
    <div data-tour-anchor={SKILLS_LIBRARY_ANCHORS.sections} className="flex flex-col gap-3">
      <SkillSection
        titleKey="com_ui_my_skills"
        skills={mySkills}
        emptyLabel={emptyLabel}
        activeSkillId={activeSkillId}
        activeFile={activeFile}
        expandedSkillId={expandedSkillId}
        isSkillEnabled={isSkillEnabled}
        onToggleExpand={onToggleExpand}
      />
      <SkillSection
        titleKey="com_ui_shared_with_me"
        skills={sharedSkills}
        emptyLabel={emptyLabel}
        activeSkillId={activeSkillId}
        activeFile={activeFile}
        expandedSkillId={expandedSkillId}
        isSkillEnabled={isSkillEnabled}
        onToggleExpand={onToggleExpand}
      />
      <SkillSection
        titleKey="com_ui_official_skills"
        skills={officialSkills}
        emptyLabel={emptyLabel}
        activeSkillId={activeSkillId}
        activeFile={activeFile}
        expandedSkillId={expandedSkillId}
        isSkillEnabled={isSkillEnabled}
        onToggleExpand={onToggleExpand}
      />
    </div>
  );
}
