import { Tools } from 'librechat-data-provider';
import { useFormContext } from 'react-hook-form';
import type { AgentForm } from '~/common';
import { useGetStartupConfig, useVerifyAgentToolAuth } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { isProtectedBOnlyTool, isToolAllowedForClassification } from '~/utils';
import Action from './Action';

export default function SearchForm() {
  const localize = useLocalize();
  const { watch } = useFormContext<AgentForm>();
  const { data: startupConfig } = useGetStartupConfig();
  const dataClassification = watch('dataClassification') ?? 'unclassified';
  const isProtectedBTool = isProtectedBOnlyTool(startupConfig, Tools.web_search);
  const allowWebSearch = isToolAllowedForClassification({
    startupConfig,
    dataClassification,
    toolId: Tools.web_search,
  });
  const { data } = useVerifyAgentToolAuth(
    { toolId: Tools.web_search },
    {
      retry: 1,
    },
  );

  return (
    <div className="w-full">
      <div className="mb-1.5 flex items-center gap-2">
        <div className="flex flex-row items-center gap-1">
          <div className="flex items-center gap-1">
            <span className="text-token-text-primary block text-sm font-medium">
              {localize('com_ui_web_search')}
            </span>
            {isProtectedBTool ? (
              <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                {localize('com_ui_classification_protected_b')}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex flex-col items-start gap-2">
        <Action
          authTypes={data?.authTypes}
          isToolAuthenticated={data?.authenticated}
          disabled={!allowWebSearch}
        />
      </div>
    </div>
  );
}
