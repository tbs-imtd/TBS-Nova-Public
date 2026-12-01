import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import type { AgentForm } from '~/common';

/** Form fields the canvas can mutate, captured together so undo is atomic. */
const TRACKED_FIELDS = ['edges', 'agent_ids', 'subagents', 'skills', 'tools'] as const;

type TrackedField = (typeof TRACKED_FIELDS)[number];
type Snapshot = { [K in TrackedField]?: AgentForm[K] };

interface UndoEntry {
  /** Localization key naming the action, shown on the undo control. */
  labelKey: string;
  snapshot: Snapshot;
}

/** Deepest history kept; canvas edits are cheap but unbounded growth is not. */
const MAX_UNDO_DEPTH = 25;

export interface CanvasUndo {
  /** Captures the current values before a mutation. Call immediately before it. */
  record: (labelKey: string) => void;
  undo: () => void;
  canUndo: boolean;
  /** Localization key of the action that would be undone next. */
  pendingLabelKey?: string;
}

/**
 * Undo for canvas edits.
 *
 * Canvas mutations write straight into the shared form, so before this the only
 * way back from an accidental delete was to abandon every unsaved change on the
 * page. Snapshots cover all fields the canvas touches, so an edit that spans two
 * of them — converting a chain writes `edges` and clears `agent_ids` — is undone
 * as one step.
 */
export default function useCanvasUndo(scopeKey: string): CanvasUndo {
  const { getValues, setValue } = useFormContext<AgentForm>();
  const [stack, setStack] = useState<UndoEntry[]>([]);
  const stackRef = useRef<UndoEntry[]>([]);

  useEffect(() => {
    stackRef.current = [];
    setStack([]);
  }, [scopeKey]);

  const record = useCallback(
    (labelKey: string) => {
      const snapshot: Snapshot = {};
      for (const field of TRACKED_FIELDS) {
        snapshot[field] = structuredClone(getValues(field)) as never;
      }

      const nextStack = [...stackRef.current, { labelKey, snapshot }].slice(-MAX_UNDO_DEPTH);
      stackRef.current = nextStack;
      setStack(nextStack);
    },
    [getValues],
  );

  const undo = useCallback(() => {
    const currentStack = stackRef.current;
    const entry = currentStack[currentStack.length - 1];

    if (!entry) {
      return;
    }

    const nextStack = currentStack.slice(0, -1);
    stackRef.current = nextStack;
    setStack(nextStack);

    for (const field of TRACKED_FIELDS) {
      setValue(field, entry.snapshot[field] as never, { shouldDirty: true });
    }
  }, [setValue]);

  return useMemo(
    () => ({
      record,
      undo,
      canUndo: stack.length > 0,
      pendingLabelKey: stack[stack.length - 1]?.labelKey,
    }),
    [record, stack, undo],
  );
}
