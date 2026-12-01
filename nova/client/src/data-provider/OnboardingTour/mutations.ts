import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MutationKeys, QueryKeys, dataService } from 'librechat-data-provider';

import type { UseMutationOptions, UseMutationResult } from '@tanstack/react-query';
import type {
  TAcknowledgeOnboardingTourRequest,
  TAcknowledgeOnboardingTourResponse,
  TOnboardingToursStateResponse,
} from 'librechat-data-provider';

type AcknowledgeOptions = UseMutationOptions<
  TAcknowledgeOnboardingTourResponse,
  Error,
  TAcknowledgeOnboardingTourRequest,
  void
>;

export const useAcknowledgeOnboardingTourMutation = (
  options?: AcknowledgeOptions,
): UseMutationResult<
  TAcknowledgeOnboardingTourResponse,
  Error,
  TAcknowledgeOnboardingTourRequest,
  void
> => {
  const queryClient = useQueryClient();
  const { onSuccess, ...mutationOptions } = options ?? {};

  return useMutation<
    TAcknowledgeOnboardingTourResponse,
    Error,
    TAcknowledgeOnboardingTourRequest,
    void
  >((payload) => dataService.acknowledgeOnboardingTour(payload), {
    mutationKey: [MutationKeys.acknowledgeOnboardingTour],
    ...mutationOptions,
    onSuccess: (response, variables, context) => {
      queryClient.setQueryData<TOnboardingToursStateResponse>(
        [QueryKeys.onboardingTours],
        (current) =>
          current
            ? {
                tours: current.tours.map((tour) =>
                  tour.config.tourId === response.receipt.tourId &&
                  tour.config.version === response.receipt.version
                    ? {
                        ...tour,
                        receipt: response.receipt,
                        shouldAutoStart: false,
                      }
                    : tour,
                ),
              }
            : current,
      );
      onSuccess?.(response, variables, context);
    },
  });
};
