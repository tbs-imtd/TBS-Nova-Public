import { useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { Check, ChevronDown } from 'lucide-react';
import { DropdownPopup } from '@librechat/client';
import type { Artifact } from '~/common';
import { displayFilename } from '~/components/Chat/Messages/Content/Parts/attachmentTypes';
import { useLocalize } from '~/hooks';

interface ArtifactFileSelectorProps {
  artifacts: Artifact[];
  currentArtifact: Artifact;
  onArtifactChange: (artifactId: string) => void;
}

const getArtifactLabel = (artifact: Artifact, fallback: string): string =>
  displayFilename(artifact.title) || fallback;

export default function ArtifactFileSelector({
  artifacts,
  currentArtifact,
  onArtifactChange,
}: ArtifactFileSelectorProps) {
  const localize = useLocalize();
  const [isOpen, setIsOpen] = useState(false);
  const fallbackLabel = localize('com_ui_artifacts');
  const currentLabel = getArtifactLabel(currentArtifact, fallbackLabel);

  if (artifacts.length <= 1) {
    return (
      <span
        className="block min-w-0 max-w-72 truncate px-2 text-sm font-medium"
        title={currentLabel}
      >
        {currentLabel}
      </span>
    );
  }

  const items = artifacts.map((artifact) => {
    const isSelected = artifact.id === currentArtifact.id;
    return {
      id: `artifact-file-${artifact.id}`,
      value: artifact.id,
      label: getArtifactLabel(artifact, fallbackLabel),
      ariaChecked: isSelected,
      icon: isSelected ? (
        <Check size={16} className="text-text-primary" aria-hidden="true" />
      ) : undefined,
      onClick: () => onArtifactChange(artifact.id),
    };
  });

  return (
    <DropdownPopup
      menuId="artifact-file-dropdown-menu"
      portal
      focusLoop
      unmountOnHide
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      placement="bottom-start"
      items={items}
      className="max-h-[min(24rem,70vh)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto"
      itemClassName="min-w-0"
      trigger={
        <MenuButton
          aria-label={`${localize('com_ui_select_file')}: ${currentLabel}`}
          title={currentLabel}
          className="flex h-9 min-w-0 max-w-72 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-text-primary outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-border-heavy"
        >
          <span className="min-w-0 truncate">{currentLabel}</span>
          <ChevronDown size={16} className="shrink-0 text-text-secondary" aria-hidden="true" />
        </MenuButton>
      }
    />
  );
}
