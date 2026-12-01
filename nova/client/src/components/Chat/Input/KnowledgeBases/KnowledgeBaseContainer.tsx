import { BookOpen } from 'lucide-react';
import type { KnowledgeBase } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import ComposerSelectionChip from '../ComposerSelectionChip';

export default function KnowledgeBaseContainer({
  knowledgeBase,
  onDelete,
  className,
}: {
  knowledgeBase: KnowledgeBase;
  onDelete: () => void;
  className?: string;
}) {
  const localize = useLocalize();

  return (
    <ComposerSelectionChip
      role="listitem"
      tone="context"
      className={className}
      icon={<BookOpen className="h-3.5 w-3.5" />}
      label={knowledgeBase.name}
      title={knowledgeBase.description || knowledgeBase.name}
      removeLabel={localize('com_ui_remove_knowledge_base_var', { 0: knowledgeBase.name })}
      onRemove={onDelete}
    />
  );
}
