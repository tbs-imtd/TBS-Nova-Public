import { useId } from 'react';
import useKnowledgeBasePersistence from '~/hooks/Nav/useKnowledgeBasePersistence';
import RecursiveFiltering from './RecursiveFiltering';
import { useChatContext } from '~/Providers';
import { useLocalize } from '~/hooks';

const KnowledgeBasePanel = () => {
  const groupLabelId = useId();
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);

  if (knowledgeBases.length === 0) {
    return null;
  }

  return (
    <div role="group" aria-labelledby={groupLabelId} className="h-auto w-full px-3 pb-3 pt-2">
      <p id={groupLabelId} className="mb-1 text-xs leading-relaxed text-text-secondary">
        {localize('com_sidepanel_knowledgebases_explainer_primary')}
      </p>
      <p className="mb-2.5 text-xs leading-relaxed text-text-secondary">
        {localize('com_sidepanel_knowledgebases_scope')}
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
