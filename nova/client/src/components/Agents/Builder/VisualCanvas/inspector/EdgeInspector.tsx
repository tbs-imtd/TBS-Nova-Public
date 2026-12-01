import { useFormContext, useWatch } from 'react-hook-form';
import { Button, Input, Label, Switch, Textarea } from '@librechat/client';
import { ArrowRightLeft, Trash2, TriangleAlert, Wand2 } from 'lucide-react';
import type { GraphEdge } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { useLocalize } from '~/hooks';
import type { CanvasEdgeData, RoutedEdgeData } from '../types';
import { updateEdgeAt } from '../canvasUtils';
import { InfoField } from './InspectorSection';

interface EdgeInspectorProps {
  data: CanvasEdgeData;
  sourceLabel: string;
  targetLabel: string;
  onDelete: () => void;
  onToggleEdgeType: () => void;
  onMigrateChain: () => void;
}

/**
 * Editors for a selected connection.
 *
 * `description`, `prompt`, and `promptKey` are real `GraphEdge` fields that were
 * previously only reachable from Configure → Advanced → Agent Handoffs, which is
 * why the canvas appeared to refuse converting edges that carried them.
 */
export default function EdgeInspector({
  data,
  sourceLabel,
  targetLabel,
  onDelete,
  onToggleEdgeType,
  onMigrateChain,
}: EdgeInspectorProps) {
  const localize = useLocalize();
  const { setValue } = useFormContext<AgentForm>();
  const rawEdges = useWatch<AgentForm, 'edges'>({ name: 'edges' });

  const patchRoutedEdge = (routed: RoutedEdgeData, patch: Partial<GraphEdge>) => {
    setValue('edges', updateEdgeAt(rawEdges ?? [], routed.edgeIndex, patch), {
      shouldDirty: true,
    });
  };

  /**
   * Read live values from the form rather than the edge snapshot: the graph is
   * rebuilt between keystrokes, and a stale snapshot would fight the input.
   */
  const liveEdge = data.kind === 'routed' ? rawEdges?.[data.edgeIndex] : undefined;
  const liveDescription = liveEdge?.description ?? '';
  const livePrompt = typeof liveEdge?.prompt === 'string' ? liveEdge.prompt : '';
  const livePromptKey = liveEdge?.promptKey ?? '';
  const liveExcludeResults = liveEdge?.excludeResults === true;

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-xl border border-border-light bg-surface-secondary px-3 py-2.5">
        <InfoField label={localize('com_agents_visual_edge_from')} value={sourceLabel} />
        <InfoField label={localize('com_agents_visual_edge_to')} value={targetLabel} />
      </div>

      {data.kind === 'routed' && (
        <>
          {/** The routing semantics decide execution, so state them where they are edited. */}
          <p className="rounded-lg border border-border-light bg-surface-secondary px-2.5 py-2 text-xs text-text-secondary">
            {localize(
              data.edgeType === 'direct'
                ? 'com_agents_visual_kind_direct_hint'
                : 'com_agents_visual_kind_handoff_hint',
            )}
          </p>

          {data.isFanOut && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-400">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {localize('com_agents_visual_fan_out_notice')}
            </p>
          )}

          <div>
            <Label htmlFor="canvas-edge-description" className="text-xs text-text-secondary">
              {localize('com_ui_agent_handoff_description')}
            </Label>
            <Input
              id="canvas-edge-description"
              placeholder={localize('com_ui_agent_handoff_description_placeholder')}
              value={liveDescription}
              disabled={!data.editable}
              onChange={(event) =>
                patchRoutedEdge(data, {
                  description: event.target.value === '' ? undefined : event.target.value,
                })
              }
              className="mt-1 h-8 text-sm"
            />
          </div>

          <div>
            <Label htmlFor="canvas-edge-prompt" className="text-xs text-text-secondary">
              {localize('com_ui_agent_handoff_prompt')}
            </Label>
            <Textarea
              id="canvas-edge-prompt"
              placeholder={localize('com_ui_agent_handoff_prompt_placeholder')}
              value={livePrompt}
              disabled={!data.editable}
              onChange={(event) =>
                patchRoutedEdge(data, {
                  prompt: event.target.value === '' ? undefined : event.target.value,
                })
              }
              className="mt-1 h-20 resize-none text-sm"
            />
          </div>

          {livePrompt !== '' && (
            <div>
              <Label htmlFor="canvas-edge-prompt-key" className="text-xs text-text-secondary">
                {localize('com_ui_agent_handoff_prompt_key')}
              </Label>
              <Input
                id="canvas-edge-prompt-key"
                placeholder={localize('com_ui_agent_handoff_prompt_key_placeholder')}
                value={livePromptKey}
                disabled={!data.editable}
                onChange={(event) =>
                  patchRoutedEdge(data, {
                    promptKey: event.target.value === '' ? undefined : event.target.value,
                  })
                }
                className="mt-1 h-8 text-sm"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-4 rounded-lg border border-border-light px-3 py-2.5">
            <div>
              <Label
                htmlFor="canvas-edge-exclude-results"
                className="text-sm font-medium text-text-primary"
              >
                {localize('com_agents_visual_exclude_results')}
              </Label>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_agents_visual_exclude_results_desc')}
              </p>
            </div>
            <Switch
              id="canvas-edge-exclude-results"
              checked={liveExcludeResults}
              disabled={!data.editable}
              aria-label={localize('com_agents_visual_exclude_results')}
              onCheckedChange={(checked) =>
                patchRoutedEdge(data, { excludeResults: checked === true })
              }
            />
          </div>

          {data.editable && !data.isFanOut && (
            <Button variant="outline" onClick={onToggleEdgeType} className="w-full rounded-xl">
              <ArrowRightLeft className="mr-1.5 size-3.5" aria-hidden="true" />
              {localize(
                data.edgeType === 'direct'
                  ? 'com_agents_visual_switch_to_handoff'
                  : 'com_agents_visual_switch_to_direct',
              )}
            </Button>
          )}
        </>
      )}

      {data.kind === 'spawn' && (
        <p className="rounded-lg border border-border-light bg-surface-secondary px-2.5 py-2 text-xs text-text-secondary">
          {localize('com_ui_agent_subagents_info')}
        </p>
      )}

      {data.kind === 'chain' && (
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-400">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {localize('com_agents_visual_chain_deprecated_notice')}
          </p>
          {data.editable && (
            <Button variant="outline" onClick={onMigrateChain} className="w-full rounded-xl">
              <Wand2 className="mr-1.5 size-3.5" aria-hidden="true" />
              {localize('com_agents_visual_convert_chain')}
            </Button>
          )}
        </div>
      )}

      {data.editable && (
        <Button variant="destructive" onClick={onDelete} className="w-full rounded-xl">
          <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
          {localize('com_agents_visual_remove_connection')}
        </Button>
      )}
    </div>
  );
}
