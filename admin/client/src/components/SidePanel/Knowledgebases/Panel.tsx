import { useId } from 'react';
import useKnowledgeBasePersistence from '~/hooks/Nav/useKnowledgeBasePersistence';
import { useChatContext } from '~/Providers';
import { useLocalize } from '~/hooks';
import RecursiveFiltering from './RecursiveFiltering';

const KnowledgeBasePanel = () => {
  const groupLabelId = useId();
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);

  if (knowledgeBases.length === 0) {
    return null;
  }

  return (
    <div
      role="group"
      aria-labelledby={groupLabelId}
      className="rounded-lg border border-border-light bg-surface-primary-alt p-3"
    >
      <p
        id={groupLabelId}
        className="mb-2.5 border-b border-border-light pb-2.5 text-xs leading-relaxed text-text-secondary"
      >
        {localize('com_sidepanel_knowledgebases_explainer_primary')}
      </p>
      <ul className="space-y-0.5">
        {knowledgeBases.map((item) => (
          <RecursiveFiltering key={item.id} data={item} onCheck={handleCheck} />
        ))}
      </ul>
    </div>
  );
};

export default KnowledgeBasePanel;
