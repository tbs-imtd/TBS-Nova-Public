import { useState, useEffect, useMemo } from 'react';

/**
 * Fisher-Yates shuffle (in-place). Returns a new shuffled copy.
 */
function shuffle<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface UseRotatingMessageOptions {
  /** Stop the rotation timer when true. */
  pause?: boolean;
}

interface UseRotatingMessageResult {
  /** The message currently displayed. */
  current: string;
  /** Index into the (shuffled) message array. */
  index: number;
}

/**
 * Cycles through an array of messages at a configurable interval, providing
 * the currently visible message and its index.
 *
 * Messages are shuffled on mount so order varies per session.
 */
export default function useRotatingMessage(
  messages: string[],
  intervalMs = 7000,
  options?: UseRotatingMessageOptions,
): UseRotatingMessageResult {
  const pause = options?.pause ?? false;

  // Shuffle once on mount (or when the message set identity changes).
  const shuffled = useMemo(() => shuffle(messages), [messages]);

  const [index, setIndex] = useState(0);

  // Advance to the next message on each interval tick.
  useEffect(() => {
    if (pause || shuffled.length <= 1) {
      return;
    }

    const id = setInterval(() => {
      setIndex((prev) => (prev + 1) % shuffled.length);
    }, intervalMs);

    return () => {
      clearInterval(id);
    };
  }, [pause, intervalMs, shuffled.length]);

  const current = shuffled[index] ?? '';

  return { current, index };
}
