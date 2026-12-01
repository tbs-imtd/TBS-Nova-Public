import { useCallback, useMemo } from 'react';
import { useLocation, useMatch, useNavigate, useSearchParams } from 'react-router-dom';
import { BuilderMode } from '~/common';

/** Mirrors the tab set in `AgentBuilderPage`, including unsaved create-route Visual drafts. */
export type BuilderTab = 'describe' | 'configure' | 'visual';

const getTabFromMode = (mode?: BuilderMode | null): BuilderTab =>
  mode === BuilderMode.describe ? 'describe' : 'configure';

const getModeFromTab = (tab: string | null, isEditing: boolean): BuilderMode =>
  tab === 'describe' && !isEditing ? BuilderMode.describe : BuilderMode.configure;

/**
 * Route-driven builder navigation used by marketplace cards, side panels,
 * and the dedicated builder page itself.
 */
export function useAgentBuilderState() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const createMatch = useMatch('/agents/new');
  const editMatch = useMatch('/agents/:agentId/edit');

  const isOpen = Boolean(createMatch || editMatch);
  const editId = editMatch?.params.agentId ?? null;
  const isEditing = editId != null;

  const initialMode = useMemo(
    () => getModeFromTab(searchParams.get('tab'), isEditing),
    [searchParams, isEditing],
  );

  const openForCreate = useCallback(() => {
    navigate('/agents/new');
  }, [navigate]);

  const openForCreateInMode = useCallback(
    (mode: BuilderMode) => {
      const tab = getTabFromMode(mode);
      navigate(tab === 'describe' ? '/agents/new?tab=describe' : '/agents/new?tab=configure');
    },
    [navigate],
  );

  const openForEdit = useCallback(
    (agentId: string, mode?: BuilderMode) => {
      if (mode === BuilderMode.describe) {
        navigate('/agents/new?tab=describe');
        return;
      }

      const tab = getTabFromMode(mode);
      navigate(`/agents/${agentId}/edit?tab=${tab}`);
    },
    [navigate],
  );

  /** Deep-links an existing agent straight to its requested builder tab. */
  const openForEditInTab = useCallback(
    (agentId: string, tab: BuilderTab) => {
      navigate(`/agents/${agentId}/edit?tab=${tab === 'describe' ? 'configure' : tab}`);
    },
    [navigate],
  );

  const close = useCallback(() => {
    const canReturnToAgents = location.pathname.startsWith('/agents/');
    navigate(canReturnToAgents ? '/agents' : '/c/new');
  }, [location.pathname, navigate]);

  return {
    isOpen,
    editId,
    initialMode,
    openForCreate,
    openForCreateInMode,
    openForEdit,
    openForEditInTab,
    close,
  };
}
