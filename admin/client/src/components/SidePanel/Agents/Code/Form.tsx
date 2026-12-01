import { Tools } from 'librechat-data-provider';
import { useFormContext } from 'react-hook-form';
import type { ExtendedFile } from '~/common';
import type { AgentForm } from '~/common';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { isProtectedBOnlyTool, isToolAllowedForClassification } from '~/utils';
import Action from './Action';
import Files from './Files';

export default function CodeForm({
  agent_id,
  files,
}: {
  agent_id: string;
  files?: [string, ExtendedFile][];
}) {
  const localize = useLocalize();
  const { watch } = useFormContext<AgentForm>();
  const { data: startupConfig } = useGetStartupConfig();
  const dataClassification = watch('dataClassification') ?? 'unclassified';
  const isProtectedBTool = isProtectedBOnlyTool(startupConfig, Tools.execute_code);
  const allowCode = isToolAllowedForClassification({
    startupConfig,
    dataClassification,
    toolId: Tools.execute_code,
  });

  return (
    <div className="w-full">
      <div className="mb-1.5 flex items-center gap-2">
        <div className="flex flex-row items-center gap-1">
          <div className="flex items-center gap-1">
            <span className="text-token-text-primary block text-sm font-medium">
              {localize('com_agents_code_interpreter_title')}
            </span>
            <span className="text-xs text-text-secondary">
              {localize('com_agents_by_librechat')}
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
        <Action disabled={!allowCode} />
        <Files agent_id={agent_id} files={files} />
      </div>
    </div>
  );
}
