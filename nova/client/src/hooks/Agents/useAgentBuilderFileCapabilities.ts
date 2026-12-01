import { useEffect } from 'react';
import { Tools, AgentCapabilities } from 'librechat-data-provider';
import { useWatch } from 'react-hook-form';
import type { UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import { isToolAllowedForClassification } from '~/utils/protectedB';
import { useGetStartupConfig } from '~/data-provider';

/** Temporary builder policy: chat Work mode and uploaded-file retrieval require these tools. */
export default function useAgentBuilderFileCapabilities({
  control,
  setValue,
}: Pick<UseFormReturn<AgentForm>, 'control' | 'setValue'>) {
  const { data: startupConfig } = useGetStartupConfig();
  const [id, dataClassification, executeCode, fileSearch] = useWatch({
    control,
    name: [
      'id',
      'dataClassification',
      AgentCapabilities.execute_code,
      AgentCapabilities.file_search,
    ],
  });
  const allowCode = isToolAllowedForClassification({
    startupConfig,
    dataClassification,
    toolId: Tools.execute_code,
  });
  const allowFileSearch = isToolAllowedForClassification({
    startupConfig,
    dataClassification,
    toolId: Tools.file_search,
  });

  useEffect(() => {
    // Reapply after loading older agents, restoring versions, or applying generated drafts.
    // Classification restrictions still take precedence over the temporary defaults.
    if (executeCode !== allowCode) {
      setValue(AgentCapabilities.execute_code, allowCode, { shouldDirty: Boolean(id) });
    }
    if (fileSearch !== allowFileSearch) {
      setValue(AgentCapabilities.file_search, allowFileSearch, { shouldDirty: Boolean(id) });
    }
  }, [allowCode, allowFileSearch, executeCode, fileSearch, id, setValue]);
}
