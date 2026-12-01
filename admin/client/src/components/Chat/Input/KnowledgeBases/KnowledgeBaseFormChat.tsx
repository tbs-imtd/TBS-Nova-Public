import { memo, useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import type { KnowledgeBase } from 'librechat-data-provider';
import useKnowledgeBasePersistence from '~/hooks/Nav/useKnowledgeBasePersistence';
import { useLocalize } from '~/hooks';
import { useChatContext } from '~/Providers';
import store from '~/store';
import KnowledgeBaseContainer from './KnowledgeBaseContainer';

type SelectedKnowledgeBase = KnowledgeBase & { parentId?: string };

const collectSelectedKnowledgeBases = (
  items: KnowledgeBase[],
  parentId?: string,
): SelectedKnowledgeBase[] => {
  let selected: SelectedKnowledgeBase[] = [];
  items.forEach((item) => {
    if (item.filters && item.filters.length > 0) {
      selected = selected.concat(collectSelectedKnowledgeBases(item.filters, item.id));
    } else if (item.checked) {
      selected.push({ ...item, parentId });
    }
  });
  return selected;
};

function KnowledgeBaseFormChat() {
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);
  const chatDirection = useRecoilValue(store.chatDirection).toLowerCase();
  const isRTL = chatDirection === 'rtl';

  const selectedKnowledgeBases = useMemo(
    () => collectSelectedKnowledgeBases(knowledgeBases ?? []),
    [knowledgeBases],
  );

  if (selectedKnowledgeBases.length === 0) {
    return null;
  }

  const rowStyle = isRTL
    ? {
        display: 'flex',
        flexDirection: 'row-reverse',
        flexWrap: 'wrap',
        gap: '4px',
        width: '100%',
        maxWidth: '100%',
      }
    : {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '4px',
        width: '100%',
        maxWidth: '100%',
      };

  return (
    <div className="mx-2 mt-2 flex flex-wrap gap-2">
      <div style={rowStyle as React.CSSProperties}>
        {selectedKnowledgeBases.map((item) => {
          const name = item.name?.startsWith('kb_') ? localize(item.name as never) : item.name;
          const description = item.description?.startsWith('kb_')
            ? localize(item.description as never)
            : item.description;
          const handleDelete = () => handleCheck(item.id, false, item.parentId);

          return (
            <div
              key={item.id}
              style={{
                flexBasis: '70px',
                flexGrow: 0,
                flexShrink: 0,
              }}
            >
              <KnowledgeBaseContainer
                knowledgeBase={{ ...item, name, description }}
                onDelete={handleDelete}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default memo(KnowledgeBaseFormChat);
