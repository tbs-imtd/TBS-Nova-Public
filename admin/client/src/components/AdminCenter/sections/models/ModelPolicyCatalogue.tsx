import { CheckCircle2, CircleX, Wrench } from 'lucide-react';
import type { DeploymentModelCatalogueResponse } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { availabilityLabel, classificationLabel, modelDisplayLabel } from './modelPolicyLabels';

interface ModelPolicyCatalogueProps {
  response: DeploymentModelCatalogueResponse;
  isFrench: boolean;
}

const availabilityIcon = (availability: 'available' | 'unavailable' | 'misconfigured') => {
  if (availability === 'available') {
    return CheckCircle2;
  }
  if (availability === 'misconfigured') {
    return Wrench;
  }
  return CircleX;
};

export default function ModelPolicyCatalogue({ response, isFrench }: ModelPolicyCatalogueProps) {
  const localize = useLocalize();
  const { catalogue, deploymentStatus } = response;

  return (
    <section aria-labelledby="model-policy-catalogue-heading" className="space-y-4">
      <div>
        <h3 id="model-policy-catalogue-heading" className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_model_policy_catalogue_title')}
        </h3>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_model_policy_catalogue_desc')}
        </p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border-light bg-surface-primary p-4">
          <dt className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
            {localize('com_ui_admin_model_policy_available')}
          </dt>
          <dd className="mt-1 text-2xl font-semibold text-text-primary">
            {deploymentStatus.availableModels}
          </dd>
        </div>
        <div className="rounded-lg border border-border-light bg-surface-primary p-4">
          <dt className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
            {localize('com_ui_admin_model_policy_unavailable')}
          </dt>
          <dd className="mt-1 text-2xl font-semibold text-text-primary">
            {deploymentStatus.unavailableModels}
          </dd>
        </div>
        <div className="rounded-lg border border-border-light bg-surface-primary p-4">
          <dt className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
            {localize('com_ui_admin_model_policy_misconfigured')}
          </dt>
          <dd className="mt-1 text-2xl font-semibold text-text-primary">
            {deploymentStatus.misconfiguredModels}
          </dd>
        </div>
      </dl>

      <div className="grid gap-4 xl:grid-cols-2">
        {catalogue.models.map((model) => {
          const StatusIcon = availabilityIcon(model.availability);
          const capabilityLabels = [
            model.capabilities.supportsTools
              ? localize('com_ui_admin_model_policy_cap_tools')
              : null,
            model.capabilities.supportsVision
              ? localize('com_ui_admin_model_policy_cap_vision')
              : null,
            model.capabilities.supportsCodeInterpreter
              ? localize('com_ui_admin_model_policy_cap_code')
              : null,
            model.capabilities.supportsWebSearch
              ? localize('com_ui_admin_model_policy_cap_web')
              : null,
            model.capabilities.supportsDeepResearch
              ? localize('com_ui_admin_model_policy_cap_research')
              : null,
          ].filter((label): label is string => label != null);

          return (
            <article
              key={model.id}
              className="rounded-lg border border-border-light bg-surface-primary p-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h4 className="font-semibold text-text-primary">
                    {modelDisplayLabel(model, isFrench)}
                  </h4>
                  <p className="mt-1 font-mono text-xs text-text-tertiary">{model.id}</p>
                </div>
                <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                  <StatusIcon className="size-4" aria-hidden="true" />
                  {availabilityLabel(model.availability, localize)}
                </span>
              </div>
              <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-text-tertiary">
                    {localize('com_ui_admin_model_policy_provider')}
                  </dt>
                  <dd className="text-text-primary">{model.provider}</dd>
                </div>
                <div>
                  <dt className="text-xs text-text-tertiary">
                    {localize('com_ui_admin_model_policy_endpoint')}
                  </dt>
                  <dd className="truncate text-text-primary" title={model.endpoint}>
                    {model.endpoint}
                  </dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {model.capabilities.classifications.map((classification) => (
                  <span
                    key={classification}
                    className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs text-text-secondary"
                  >
                    {classificationLabel(classification, localize)}
                  </span>
                ))}
                {capabilityLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs text-text-secondary"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
