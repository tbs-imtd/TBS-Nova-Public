import { atom, getDefaultStore, useAtomValue } from 'jotai';
import { guardrailPreparationProgressSchema } from 'librechat-data-provider';
import type { GuardrailPreparationProgress } from 'librechat-data-provider';

/**
 * Safety preparation progress per generation stream (a stream is identified by its
 * conversation). Several streams can be pending at once; each response shows only its own.
 */
export const guardrailPreparationAtom = atom<
  Readonly<Record<string, GuardrailPreparationProgress>>
>({});

/**
 * The stream of a conversation started in this view whose placeholder has no server
 * conversation identifier yet. Only that stream's progress may appear in a new conversation.
 */
export const guardrailPreparationNewStreamAtom = atom<string | null>(null);

/** Records server-sent progress for a stream; anything malformed is ignored. */
export function setGuardrailPreparation(streamId: string, data: unknown): void {
  const parsed = guardrailPreparationProgressSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }
  const store = getDefaultStore();
  store.set(guardrailPreparationAtom, {
    ...store.get(guardrailPreparationAtom),
    [streamId]: parsed.data,
  });
}

/**
 * Clears one stream's progress, never another stream's. When the stream ends, its
 * new-conversation link goes too; a stream that is only (re)subscribing keeps it.
 */
export function clearGuardrailPreparation(streamId: string, ended = true): void {
  const store = getDefaultStore();
  const current = store.get(guardrailPreparationAtom);
  if (Object.prototype.hasOwnProperty.call(current, streamId)) {
    const { [streamId]: _removed, ...rest } = current;
    store.set(guardrailPreparationAtom, rest);
  }
  if (ended && store.get(guardrailPreparationNewStreamAtom) === streamId) {
    store.set(guardrailPreparationNewStreamAtom, null);
  }
}

/** Links a newly started conversation's placeholder to its stream. */
export function setGuardrailPreparationNewStream(streamId: string): void {
  getDefaultStore().set(guardrailPreparationNewStreamAtom, streamId);
}

/** Pending progress of the conversation's own stream, or undefined. */
export function useGuardrailPreparation(
  conversationId: string | null | undefined,
): GuardrailPreparationProgress | undefined {
  const streams = useAtomValue(guardrailPreparationAtom);
  const newStream = useAtomValue(guardrailPreparationNewStreamAtom);
  // A new conversation's placeholder has no server identifier until the stream creates it.
  const streamId = conversationId == null || conversationId === 'new' ? newStream : conversationId;
  const progress = streamId != null ? streams[streamId] : undefined;
  return progress != null && progress.phase !== 'ready' ? progress : undefined;
}
