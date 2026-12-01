/**
 * StepAdvanced – Wizard step 6: Handoffs, agent chain, max steps, support contact.
 *
 * This step contains optional advanced settings. All fields are optional,
 * and the step can be skipped entirely.
 */
import { useMemo } from 'react';
import { useFormContext, useWatch, Controller } from 'react-hook-form';
import { Bot, Link2, Settings, Mail, Waypoints } from 'lucide-react';
import { AgentCapabilities } from 'librechat-data-provider';
import { Button, Switch } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { useAgentPanelContext } from '~/Providers';
import MaxAgentSteps from '~/components/SidePanel/Agents/Advanced/MaxAgentSteps';
import AgentHandoffs from '~/components/SidePanel/Agents/Advanced/AgentHandoffs';
import AgentSubagents from '~/components/SidePanel/Agents/Advanced/AgentSubagents';
import AgentChain from '~/components/SidePanel/Agents/Advanced/AgentChain';
import type { AgentForm } from '~/common';

export default function StepAdvanced({
  showHeader = true,
  showSubagents = true,
  onGoToVisual,
}: {
  showHeader?: boolean;
  showSubagents?: boolean;
  onGoToVisual?: () => void;
}) {
  const { control, watch, setValue } = useFormContext<AgentForm>();
  const localize = useLocalize();
  const endAfterTools = watch('end_after_tools') === true;
  const hideSequentialOutputs = watch('hide_sequential_outputs') === true;
  const currentAgentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const { agentsConfig } = useAgentPanelContext();
  const { capabilities: capFlags } = agentsConfig ?? {};
  const chainEnabled = useMemo(
    () => capFlags?.includes(AgentCapabilities.chain) ?? false,
    [capFlags],
  );
  const subagentsEnabled = useMemo(
    () => capFlags?.includes(AgentCapabilities.subagents) ?? false,
    [capFlags],
  );
  const endAfterToolsEnabled = capFlags?.includes(AgentCapabilities.end_after_tools) ?? false;
  const hideSequentialOutputsEnabled =
    capFlags?.includes(AgentCapabilities.hide_sequential_outputs) ?? false;

  return (
    <div className="space-y-8">
      {showHeader && (
        <div>
          <h3 className="text-xl font-bold text-text-primary">
            {localize('com_agents_builder_advanced_heading')}
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            {localize('com_agents_builder_advanced_desc')}
          </p>
        </div>
      )}

      {/* Max Agent Steps */}
      <div className="rounded-xl border border-border-light p-5">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
            <Settings className="size-4" aria-hidden="true" />
          </div>
          <MaxAgentSteps variant="builder" />
        </div>
      </div>

      {(endAfterToolsEnabled || hideSequentialOutputsEnabled) && (
        <div className="rounded-xl border border-border-light p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
              <Settings className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-4">
              <div>
                <h4 className="text-sm font-semibold text-text-primary">
                  {localize('com_agents_builder_advanced_tool_behavior')}
                </h4>
                <p className="mt-0.5 text-xs text-text-secondary">
                  {localize('com_agents_builder_advanced_tool_behavior_desc')}
                </p>
              </div>
              <div className="space-y-3">
                {endAfterToolsEnabled && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <label
                        className="text-sm font-medium text-text-primary"
                        htmlFor="builder-end-after-tools"
                      >
                        {localize('com_agents_builder_advanced_end_after_tools')}
                      </label>
                      <p
                        id="builder-end-after-tools-description"
                        className="mt-0.5 text-xs text-text-secondary"
                      >
                        {localize('com_agents_builder_advanced_end_after_tools_desc')}
                      </p>
                    </div>
                    <Switch
                      id="builder-end-after-tools"
                      checked={endAfterTools}
                      aria-label={localize('com_agents_builder_advanced_end_after_tools')}
                      aria-describedby="builder-end-after-tools-description"
                      onCheckedChange={(checked) =>
                        setValue(AgentCapabilities.end_after_tools, checked, {
                          shouldDirty: true,
                          shouldTouch: true,
                          shouldValidate: true,
                        })
                      }
                    />
                  </div>
                )}
                {hideSequentialOutputsEnabled && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <label
                        className="text-sm font-medium text-text-primary"
                        htmlFor="builder-hide-sequential-outputs"
                      >
                        {localize('com_agents_builder_advanced_hide_sequential_outputs')}
                      </label>
                      <p
                        id="builder-hide-sequential-outputs-description"
                        className="mt-0.5 text-xs text-text-secondary"
                      >
                        {localize('com_agents_builder_advanced_hide_sequential_outputs_desc')}
                      </p>
                    </div>
                    <Switch
                      id="builder-hide-sequential-outputs"
                      checked={hideSequentialOutputs}
                      aria-label={localize('com_agents_builder_advanced_hide_sequential_outputs')}
                      aria-describedby="builder-hide-sequential-outputs-description"
                      onCheckedChange={(checked) =>
                        setValue(AgentCapabilities.hide_sequential_outputs, checked, {
                          shouldDirty: true,
                          shouldTouch: true,
                          shouldValidate: true,
                        })
                      }
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subagents */}
      {showSubagents && subagentsEnabled && (
        <div className="rounded-xl border border-border-light p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
              <Bot className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <Controller
                name="subagents"
                control={control}
                render={({ field }) => (
                  <AgentSubagents field={field} currentAgentId={currentAgentId} />
                )}
              />
            </div>
          </div>
        </div>
      )}

      {/* Agent Handoffs */}
      <div className="rounded-xl border border-border-light p-5">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
            <Waypoints className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-text-primary">
                  {localize('com_ui_agent_handoffs')}
                </h4>
                {onGoToVisual && (
                  <Button
                    variant="outline"
                    className="h-7 rounded-lg px-2.5 text-xs"
                    onClick={onGoToVisual}
                  >
                    {localize('com_agents_visual_open')}
                  </Button>
                )}
              </div>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_ui_agent_handoff_info')}
              </p>
            </div>
            <Controller
              name="edges"
              control={control}
              defaultValue={[]}
              render={({ field }) => (
                <AgentHandoffs field={field} currentAgentId={currentAgentId} />
              )}
            />
          </div>
        </div>
      </div>

      {/* Agent Chain (if capability enabled) */}
      {chainEnabled && (
        <div className="rounded-xl border border-border-light p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
              <Link2 className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h4 className="text-sm font-semibold text-text-primary">
                  {localize('com_ui_agent_chain')}
                </h4>
                <p className="mt-0.5 text-xs text-text-secondary">
                  {localize('com_ui_agent_chain_info')}
                </p>
              </div>
              <Controller
                name="agent_ids"
                control={control}
                defaultValue={[]}
                render={({ field }) => <AgentChain field={field} currentAgentId={currentAgentId} />}
              />
            </div>
          </div>
        </div>
      )}

      {/* Support Contact */}
      <div className="rounded-xl border border-border-light p-5">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
            <Mail className="size-4" aria-hidden="true" />
          </div>
          <div className="flex-1 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-text-primary">
                {localize('com_agents_builder_advanced_support')}
              </h4>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_agents_builder_advanced_support_desc')}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Controller
                name="support_contact.name"
                control={control}
                render={({ field }) => (
                  <div className="space-y-1">
                    <label
                      className="text-xs font-medium text-text-secondary"
                      htmlFor="builder-support-name"
                    >
                      {localize('com_agents_builder_advanced_support_name')}
                    </label>
                    <input
                      id="builder-support-name"
                      type="text"
                      {...field}
                      value={field.value ?? ''}
                      placeholder={localize('com_agents_builder_advanced_support_name_placeholder')}
                      className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit"
                    />
                  </div>
                )}
              />
              <Controller
                name="support_contact.email"
                control={control}
                render={({ field }) => (
                  <div className="space-y-1">
                    <label
                      className="text-xs font-medium text-text-secondary"
                      htmlFor="builder-support-email"
                    >
                      {localize('com_agents_builder_advanced_support_email')}
                    </label>
                    <input
                      id="builder-support-email"
                      type="email"
                      {...field}
                      value={field.value ?? ''}
                      placeholder={localize(
                        'com_agents_builder_advanced_support_email_placeholder',
                      )}
                      className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit"
                    />
                  </div>
                )}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
