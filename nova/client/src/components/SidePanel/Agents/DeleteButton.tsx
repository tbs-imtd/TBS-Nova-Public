import { memo, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import {
  Label,
  Button,
  Input,
  OGDialog,
  TrashIcon,
  useToastContext,
  OGDialogTrigger,
  OGDialogTemplate,
} from '@librechat/client';
import type { Agent, AgentCreateParams } from 'librechat-data-provider';
import type { UseMutationResult } from '@tanstack/react-query';
import { logger, getDefaultAgentFormValues } from '~/utils';
import { useDeleteAgentMutation, useGetAgentDeletePreviewQuery } from '~/data-provider';
import { isEphemeralAgent } from '~/common';
import { useLocalize } from '~/hooks';
import store from '~/store';

function DeleteButton({
  agent_id,
  setCurrentAgentId,
  createMutation,
}: {
  agent_id: string;
  setCurrentAgentId: React.Dispatch<React.SetStateAction<string | undefined>>;
  createMutation: UseMutationResult<Agent, Error, AgentCreateParams>;
}) {
  const localize = useLocalize();
  const { reset } = useFormContext();
  const { showToast } = useToastContext();
  const [open, setOpen] = useState(false);
  const [confirmationName, setConfirmationName] = useState('');
  const setConversation = useSetRecoilState(store.conversationByIndex(0));
  const conversationAgentId = useRecoilValue(store.conversationAgentIdByIndex(0));
  const previewQuery = useGetAgentDeletePreviewQuery(agent_id, { enabled: open });

  const deleteAgent = useDeleteAgentMutation({
    onSuccess: (_, vars, context) => {
      const updatedList = context as Agent[] | undefined;
      if (!updatedList) {
        return;
      }

      showToast({
        message: localize('com_ui_agent_deleted'),
        status: 'success',
      });
      setOpen(false);

      if (createMutation.data?.id ?? '') {
        logger.log('agents', 'resetting createMutation');
        createMutation.reset();
      }

      const firstAgent = updatedList[0] as Agent | undefined;
      if (!firstAgent) {
        setCurrentAgentId(undefined);
        reset(getDefaultAgentFormValues());
        setConversation((prev) => (prev ? { ...prev, agent_id: '' } : prev));
        return;
      }

      if (vars.agent_id === conversationAgentId) {
        setConversation((prev) => (prev ? { ...prev, model: '', agent_id: firstAgent.id } : prev));
        return;
      }

      const currentAgent = updatedList.find((agent) => agent.id === conversationAgentId);

      if (currentAgent) {
        setCurrentAgentId(currentAgent.id);
      }

      setCurrentAgentId(firstAgent.id);
    },
    onError: (error) => {
      console.error(error);
      showToast({
        message: localize('com_ui_agent_delete_error'),
        status: 'error',
      });
    },
  });

  const preview = previewQuery.data;
  const confirmationNames = preview?.confirmationNames ?? [];
  const expectedName = confirmationNames[0] ?? '';
  const isMarketplacePublished = preview?.isMarketplacePublished === true;
  const sharedPrincipals = preview?.sharedPrincipals ?? [];
  const canDelete =
    !isMarketplacePublished &&
    confirmationNames.includes(confirmationName.trim()) &&
    !deleteAgent.isLoading;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setConfirmationName('');
    }
  };

  if (isEphemeralAgent(agent_id)) {
    return null;
  }

  return (
    <OGDialog open={open} onOpenChange={handleOpenChange}>
      <OGDialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          aria-label={localize('com_ui_delete_agent')}
          title={localize('com_ui_delete_agent')}
          type="button"
        >
          <div className="flex w-full items-center justify-center gap-2 text-red-500">
            <TrashIcon />
          </div>
        </Button>
      </OGDialogTrigger>
      <OGDialogTemplate
        title={localize('com_ui_delete_agent')}
        className="max-w-[450px]"
        main={
          <>
            <div className="flex w-full flex-col items-center gap-2">
              <div className="grid w-full items-center gap-3">
                {isMarketplacePublished ? (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-100">
                    {localize('com_agents_delete_marketplace_blocked')}
                  </p>
                ) : (
                  <>
                    {sharedPrincipals.length > 0 && (
                      <div className="rounded-lg border border-red-200 bg-white/70 p-3 text-sm dark:border-red-900/50 dark:bg-red-950/30">
                        <p className="font-medium">
                          {localize('com_agents_delete_shared_warning')}
                        </p>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                          {sharedPrincipals.map((principal) => (
                            <li key={`${principal.type}-${principal.id ?? principal.name}`}>
                              {principal.name || principal.email || principal.id}
                              {principal.email ? ` (${principal.email})` : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <Label htmlFor="delete-agent" className="text-left text-sm font-medium">
                      {localize('com_agents_delete_confirmation_label', { 0: expectedName })}
                    </Label>
                    <Input
                      id="delete-agent"
                      value={confirmationName}
                      onChange={(event) => setConfirmationName(event.target.value)}
                      autoComplete="off"
                    />
                  </>
                )}
              </div>
            </div>
          </>
        }
        selection={
          <Button
            className="bg-red-600 text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-red-800"
            disabled={!canDelete}
            onClick={() => {
              if (!canDelete) {
                return;
              }
              deleteAgent.mutate({ agent_id, confirmationName: confirmationName.trim() });
            }}
            aria-busy={deleteAgent.isLoading || undefined}
          >
            {previewQuery.isLoading ? localize('com_ui_loading') : localize('com_ui_delete')}
          </Button>
        }
      />
    </OGDialog>
  );
}

const MemoizedDeleteButton = memo(
  DeleteButton,
  (prevProps, nextProps) =>
    prevProps.agent_id === nextProps.agent_id &&
    prevProps.setCurrentAgentId === nextProps.setCurrentAgentId &&
    prevProps.createMutation.data?.id === nextProps.createMutation.data?.id &&
    prevProps.createMutation.isLoading === nextProps.createMutation.isLoading,
);
MemoizedDeleteButton.displayName = 'DeleteButton';

export default MemoizedDeleteButton;
