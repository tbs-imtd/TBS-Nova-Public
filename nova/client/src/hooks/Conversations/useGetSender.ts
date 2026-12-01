import { useCallback } from 'react';
import { getResponseSender } from 'librechat-data-provider';
import type { TEndpointOption, TEndpointsConfig } from 'librechat-data-provider';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { getResponseSenderOption } from '~/utils/modelSpecSelection';

export default function useGetSender() {
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();
  const { data: startupConfig } = useGetStartupConfig();
  return useCallback(
    (endpointOption: TEndpointOption) => {
      const { modelDisplayLabel } = endpointsConfig?.[endpointOption.endpoint ?? ''] ?? {};
      const senderOption = getResponseSenderOption({
        endpointOption,
        modelSpecs: startupConfig?.modelSpecs?.list ?? [],
      });
      return getResponseSender({ ...senderOption, modelDisplayLabel });
    },
    [endpointsConfig, startupConfig?.modelSpecs?.list],
  );
}
