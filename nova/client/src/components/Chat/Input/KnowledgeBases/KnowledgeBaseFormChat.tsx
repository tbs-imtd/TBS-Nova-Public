import { memo, useMemo } from 'react';
import type { KnowledgeBase } from 'librechat-data-provider';
import useKnowledgeBasePersistence from '~/hooks/Nav/useKnowledgeBasePersistence';
import KnowledgeBaseContainer from './KnowledgeBaseContainer';
import { useChatContext } from '~/Providers';
import { useLocalize } from '~/hooks';

type SelectedKnowledgeBase = KnowledgeBase & { parentId?: string };

const collectSelectedKnowledgeBases = (
  items: KnowledgeBase[],
  parentId?: string,
): SelectedKnowledgeBase[] =>
  items.flatMap((item) => {
    if (item.filters && item.filters.length > 0) {
      return collectSelectedKnowledgeBases(item.filters, item.id);
    }

    return item.checked ? [{ ...item, parentId }] : [];
  });

function KnowledgeBaseFormChat() {
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);

  const selectedKnowledgeBases = useMemo(
    () => collectSelectedKnowledgeBases(knowledgeBases ?? []),
    [knowledgeBases],
  );

  if (selectedKnowledgeBases.length === 0) {
    return null;
  }

  return (
    <>
      {selectedKnowledgeBases.map((item) => {
        const name = item.name?.startsWith('kb_') ? localize(item.name as never) : item.name;
        const description = item.description?.startsWith('kb_')
          ? localize(item.description as never)
          : item.description;
        const handleDelete = () => handleCheck(item.id, false, item.parentId);

        return (
          <KnowledgeBaseContainer
            key={item.id}
            knowledgeBase={{ ...item, name, description }}
            onDelete={handleDelete}
          />
        );
      })}
    </>
  );
}

export default memo(KnowledgeBaseFormChat);
