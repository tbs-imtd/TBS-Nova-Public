import { useState, useCallback, useEffect, useMemo } from 'react';
import { useRecoilState, useRecoilValue } from 'recoil';
import { dataService, TError, getConfigDefaults } from 'librechat-data-provider';
import type {
  KnowledgeBase,
  KnowledgeBaseDefinitionAPI,
  TConversation,
} from 'librechat-data-provider';
import { useAuthContext } from '~/hooks/AuthContext';
import useLocalize from '~/hooks/useLocalize';
import { useGetStartupConfig } from '~/data-provider';
import knowledgeBasesState from '~/store/knowledgeBases';
import store from '~/store';

const { getKnowledgeBases: fetchKnowledgeBaseDefinitions } = dataService as unknown as {
  getKnowledgeBases: (params?: {
    conversationId?: string;
    agentId?: string;
  }) => Promise<KnowledgeBaseDefinitionAPI[]>;
};

const dedupeKnowledgeBases = (
  items: KnowledgeBaseDefinitionAPI[],
): KnowledgeBaseDefinitionAPI[] => {
  const seen = new Set<string>();
  return items
    .filter((item) => {
      const id = item?.id?.trim?.() ?? item?.id;
      if (!id || seen.has(id)) {
        return false;
      }
      seen.add(id);
      return true;
    })
    .map((item) => ({
      ...item,
      filters: item.filters ? dedupeKnowledgeBases(item.filters) : undefined,
    }));
};

const useKnowledgeBasePersistence = (
  conversation?: Pick<TConversation, 'conversationId' | 'agent_id'> | null,
) => {
  const [knowledgeBases, setKnowledgeBases] = useRecoilState(knowledgeBasesState);
  const { user } = useAuthContext();
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const { data: startupConfig } = useGetStartupConfig();
  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? getConfigDefaults().interface,
    [startupConfig],
  );
  const knowledgeBasesEnabled = interfaceConfig.knowledgeBases !== false;

  const [apiRawDefinitions, setApiRawDefinitions] = useState<KnowledgeBaseDefinitionAPI[]>([]);
  const [isLoadingDefinitions, setIsLoadingDefinitions] = useState(true);
  const [definitionError, setDefinitionError] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const areKnowledgeBasesEqual = useCallback((prev: KnowledgeBase[], next: KnowledgeBase[]) => {
    if (prev.length !== next.length) {
      return false;
    }

    const compareItem = (a: KnowledgeBase, b: KnowledgeBase): boolean => {
      if (
        a.id !== b.id ||
        a.name !== b.name ||
        a.description !== b.description ||
        a.category !== b.category ||
        a.dataClassification !== b.dataClassification ||
        a.global !== b.global ||
        a.checked !== b.checked ||
        a.indeterminate !== b.indeterminate
      ) {
        return false;
      }

      const aFilters = a.filters ?? [];
      const bFilters = b.filters ?? [];
      if (aFilters.length !== bFilters.length) {
        return false;
      }

      return aFilters.every((filter, index) => compareItem(filter, bFilters[index]));
    };

    return prev.every((item, index) => compareItem(item, next[index]));
  }, []);

  useEffect(() => {
    const handleKnowledgeBaseUpdated = () => setRefreshVersion((prev) => prev + 1);
    window.addEventListener('knowledge-bases-updated', handleKnowledgeBaseUpdated);
    return () => window.removeEventListener('knowledge-bases-updated', handleKnowledgeBaseUpdated);
  }, []);

  useEffect(() => {
    const loadRawDefinitions = async () => {
      setIsLoadingDefinitions(true);
      setDefinitionError(null);
      try {
        const definitions = await fetchKnowledgeBaseDefinitions({
          conversationId:
            conversation?.conversationId && conversation.conversationId !== 'new'
              ? conversation.conversationId
              : undefined,
          agentId: conversation?.agent_id ?? undefined,
        });
        setApiRawDefinitions(definitions);
      } catch (err) {
        const apiError = err as TError;
        console.error('Error loading raw knowledge base definitions:', apiError);
        setDefinitionError(apiError?.message || 'Failed to load raw knowledge base definitions');
      } finally {
        setIsLoadingDefinitions(false);
      }
    };

    if (!knowledgeBasesEnabled) {
      setKnowledgeBases([]);
      setApiRawDefinitions([]);
      setIsLoadingDefinitions(false);
      setDefinitionError(null);
      return;
    }

    if (user) {
      loadRawDefinitions();
    } else {
      setKnowledgeBases([]);
      setApiRawDefinitions([]);
      setIsLoadingDefinitions(false);
      setDefinitionError(null);
    }
  }, [
    conversation?.agent_id,
    conversation?.conversationId,
    knowledgeBasesEnabled,
    user,
    lang,
    refreshVersion,
    setKnowledgeBases,
  ]);

  useEffect(() => {
    if (!knowledgeBasesEnabled) {
      if (knowledgeBases.length > 0) {
        setKnowledgeBases([]);
      }
      return;
    }

    if (isLoadingDefinitions) {
      return;
    }

    if (definitionError) {
      console.error('Error loading knowledge base definitions:', definitionError);
      if (knowledgeBases.length > 0) {
        setKnowledgeBases([]);
      }
      return;
    }

    if (!user) {
      if (knowledgeBases.length > 0) {
        setKnowledgeBases([]);
      }
      return;
    }

    if (apiRawDefinitions.length === 0 && knowledgeBases.length > 0) {
      setKnowledgeBases([]);
      return;
    }
    if (apiRawDefinitions.length === 0 && knowledgeBases.length === 0) {
      return;
    }

    const transformAndLocalize = (apiItems: KnowledgeBaseDefinitionAPI[]): KnowledgeBase[] => {
      return dedupeKnowledgeBases(apiItems).map((item) => {
        let localizedName;
        if (item.nameKey) {
          const translation = localize(item.nameKey as any);
          localizedName =
            translation !== item.nameKey && translation !== ''
              ? translation
              : item.nameKey || item.id;
        } else {
          localizedName = item.id;
        }

        const localizedDescription = item.descriptionKey
          ? localize(item.descriptionKey as any)
          : '';

        return {
          id: item.id,
          name: localizedName,
          description: localizedDescription,
          category: item.category as KnowledgeBase['category'],
          dataClassification: item.dataClassification ?? 'unclassified',
          global: item.global,
          checked: false,
          indeterminate: false,
          nameKey: item.nameKey,
          descriptionKey: item.descriptionKey,
          kbId: item.kbId,
          filters: item.filters ? transformAndLocalize(item.filters) : undefined,
        };
      });
    };

    const newlyLocalizedKBs = transformAndLocalize(apiRawDefinitions);

    const updateKBWithFilters = (kb: KnowledgeBase, prevKB?: KnowledgeBase): KnowledgeBase => {
      const newKB = {
        ...kb,
        checked: prevKB?.checked ?? kb.checked,
        indeterminate: prevKB?.indeterminate ?? kb.indeterminate,
      };

      if (kb.filters) {
        newKB.filters = kb.filters.map((filter) =>
          updateKBWithFilters(
            filter,
            prevKB?.filters?.find((pf) => pf.id === filter.id),
          ),
        );
      }

      return newKB;
    };

    if (newlyLocalizedKBs.length === 0) {
      if (user && knowledgeBases.length > 0) {
        setKnowledgeBases([]);
      }
      return;
    }

    const newKBs = newlyLocalizedKBs.map((apiKB) => {
      const prevRecoilKB = knowledgeBases.find((prev) => prev.id === apiKB.id);
      return updateKBWithFilters(apiKB, prevRecoilKB);
    });

    if (!areKnowledgeBasesEqual(knowledgeBases, newKBs)) {
      setKnowledgeBases(newKBs);
    }
  }, [
    apiRawDefinitions,
    isLoadingDefinitions,
    definitionError,
    setKnowledgeBases,
    user,
    localize,
    lang,
    areKnowledgeBasesEqual,
    knowledgeBasesEnabled,
    knowledgeBases,
  ]);

  const updateChildrenCheck = useCallback(
    (items: KnowledgeBase[], checked: boolean): KnowledgeBase[] => {
      return items.map((item) => ({
        ...item,
        checked,
        indeterminate: false,
        filters: item.filters ? updateChildrenCheck(item.filters, checked) : item.filters,
      }));
    },
    [],
  );

  const updateCheckedStatus = useCallback(
    (
      items: KnowledgeBase[],
      ids: string | string[],
      checked: boolean,
      parentId?: string,
    ): KnowledgeBase[] => {
      const idsArray = Array.isArray(ids) ? ids : [ids];

      return items.map((item) => {
        if (idsArray.includes(item.id)) {
          const updatedItem = {
            ...item,
            checked,
            indeterminate: false,
          };

          if (item.filters) {
            updatedItem.filters = updateChildrenCheck(item.filters, checked);
          }

          return updatedItem;
        }

        if (item.id === parentId && item.filters) {
          const updatedFilters = updateCheckedStatus(item.filters, idsArray, checked);
          const allChecked = updatedFilters.every((filter) => filter.checked);
          const someChecked = updatedFilters.some(
            (filter) => filter.checked || filter.indeterminate,
          );

          return {
            ...item,
            checked: allChecked,
            indeterminate: !allChecked && someChecked,
            filters: updatedFilters,
          };
        }

        if (item.filters) {
          const updatedFilters = updateCheckedStatus(item.filters, idsArray, checked, parentId);
          const filtersChanged = JSON.stringify(updatedFilters) !== JSON.stringify(item.filters);

          if (filtersChanged) {
            const allChecked = updatedFilters.every((filter) => filter.checked);
            const someChecked = updatedFilters.some(
              (filter) => filter.checked || filter.indeterminate,
            );

            return {
              ...item,
              checked: allChecked,
              indeterminate: !allChecked && someChecked,
              filters: updatedFilters,
            };
          }
        }

        return item;
      });
    },
    [updateChildrenCheck],
  );

  const handleCheck = useCallback(
    (ids: string | string[], checked: boolean, parentId?: string) => {
      setKnowledgeBases((prevKBs) => updateCheckedStatus(prevKBs, ids, checked, parentId));
    },
    [setKnowledgeBases, updateCheckedStatus],
  );

  return { knowledgeBases, handleCheck };
};

export default useKnowledgeBasePersistence;
