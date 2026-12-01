import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useForm, FormProvider } from 'react-hook-form';
import {
  AuthTypeEnum,
  AuthorizationTypeEnum,
  TokenExchangeMethodEnum,
} from 'librechat-data-provider';
import {
  Label,
  OGDialog,
  TrashIcon,
  OGDialogTrigger,
  useToastContext,
  OGDialogTemplate,
} from '@librechat/client';
import type { ActionAuthForm } from '~/common';
import ActionsAuth from '~/components/SidePanel/Builder/ActionsAuth';
import { useAgentPanelContext } from '~/Providers/AgentPanelContext';
import { useDeleteAgentAction } from '~/data-provider';
import { Panel, isEphemeralAgent } from '~/common';
import ActionsInput from './ActionsInput';
import { useLocalize } from '~/hooks';

const DEFAULT_ACTION_AUTH_FORM: ActionAuthForm = {
  type: AuthTypeEnum.None,
  saved_auth_fields: false,
  api_key: '',
  authorization_type: AuthorizationTypeEnum.Basic,
  custom_auth_header: '',
  oauth_client_id: '',
  oauth_client_secret: '',
  authorization_url: '',
  client_url: '',
  scope: '',
  token_exchange_method: TokenExchangeMethodEnum.DefaultPost,
};

export default function ActionsPanel({
  onDirtyChange,
}: {
  onDirtyChange?: (isDirty: boolean) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { setActivePanel, action, setAction, agent_id } = useAgentPanelContext();
  const [isSpecDirty, setIsSpecDirty] = useState(false);
  const deleteAgentAction = useDeleteAgentAction({
    onSuccess: () => {
      showToast({
        message: localize('com_assistants_delete_actions_success'),
        status: 'success',
      });
      onDirtyChange?.(false);
      setActivePanel(Panel.builder);
      setAction(undefined);
    },
    onError(error) {
      showToast({
        message: (error as Error).message ?? localize('com_assistants_delete_actions_error'),
        status: 'error',
      });
    },
  });

  const methods = useForm<ActionAuthForm>({
    defaultValues: DEFAULT_ACTION_AUTH_FORM,
  });

  const {
    reset,
    formState: { isDirty: isAuthDirty },
  } = methods;
  const isDirty = isAuthDirty || isSpecDirty;

  useEffect(() => {
    reset({
      ...DEFAULT_ACTION_AUTH_FORM,
      type: action?.metadata.auth?.type ?? AuthTypeEnum.None,
      api_key: action?.metadata.api_key ?? '',
      authorization_type: action?.metadata.auth?.authorization_type ?? AuthorizationTypeEnum.Basic,
      custom_auth_header: action?.metadata.auth?.custom_auth_header ?? '',
      oauth_client_id: action?.metadata.oauth_client_id ?? '',
      oauth_client_secret: action?.metadata.oauth_client_secret ?? '',
      authorization_url: action?.metadata.auth?.authorization_url ?? '',
      client_url: action?.metadata.auth?.client_url ?? '',
      scope: action?.metadata.auth?.scope ?? '',
      token_exchange_method:
        action?.metadata.auth?.token_exchange_method ?? TokenExchangeMethodEnum.DefaultPost,
    });
  }, [action, reset]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(
    () => () => {
      onDirtyChange?.(false);
    },
    [onDirtyChange],
  );

  const closePanel = useCallback(() => {
    if (isDirty && !window.confirm(localize('com_agents_builder_leave_unsaved_confirm'))) {
      return;
    }
    onDirtyChange?.(false);
    setActivePanel(Panel.builder);
    setAction(undefined);
  }, [isDirty, localize, onDirtyChange, setAction, setActivePanel]);

  return (
    <FormProvider {...methods}>
      <form className="h-full grow overflow-hidden">
        <div className="h-full overflow-auto px-2 text-sm">
          <div className="flex min-h-full flex-col pb-3">
            <div>
              <div className="relative flex flex-col items-center px-16 pt-2 text-center">
                <div className="absolute left-0 top-6">
                  <button
                    type="button"
                    className="btn btn-neutral relative"
                    aria-label={localize('com_ui_back_to_builder')}
                    onClick={closePanel}
                  >
                    <div className="flex w-full items-center justify-center gap-2">
                      <ChevronLeft />
                    </div>
                  </button>
                </div>

                {!!action && (
                  <OGDialog>
                    <OGDialogTrigger asChild>
                      <div className="absolute right-0 top-6">
                        <button
                          type="button"
                          disabled={isEphemeralAgent(agent_id) || !action.action_id}
                          className="btn btn-neutral border-token-border-light relative h-9 rounded-lg font-medium"
                          aria-label={localize('com_ui_delete_action')}
                        >
                          <TrashIcon className="text-red-500" />
                        </button>
                      </div>
                    </OGDialogTrigger>
                    <OGDialogTemplate
                      showCloseButton={false}
                      title={localize('com_ui_delete_action')}
                      className="max-w-[450px]"
                      main={
                        <Label className="text-left text-sm font-medium">
                          {localize('com_ui_delete_action_confirm')}
                        </Label>
                      }
                      selection={{
                        selectHandler: () => {
                          if (isEphemeralAgent(agent_id)) {
                            return showToast({
                              message: localize('com_agents_no_agent_id_error'),
                              status: 'error',
                            });
                          }
                          deleteAgentAction.mutate({
                            action_id: action.action_id,
                            agent_id: agent_id || '',
                          });
                        },
                        selectClasses:
                          'bg-red-700 dark:bg-red-600 hover:bg-red-800 dark:hover:bg-red-800 transition-color duration-200 text-white',
                        selectText: localize('com_ui_delete'),
                      }}
                    />
                  </OGDialog>
                )}

                <div className="text-xl font-medium">
                  {localize(action ? 'com_assistants_edit_action' : 'com_assistants_add_actions')}
                </div>
                <div className="text-xs text-text-secondary">
                  {localize('com_assistants_actions_info')}
                </div>
              </div>
              <ActionsAuth />
            </div>
            <div className="flex flex-1 flex-col">
              <ActionsInput
                action={action}
                agent_id={agent_id}
                setAction={setAction}
                onDirtyChange={setIsSpecDirty}
              />
            </div>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
