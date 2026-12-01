import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Tracks an element's own width.
 *
 * The canvas toolbar has to condense when the Agents list panel opens, and no
 * viewport media query can see that panel — the window has not changed size.
 * Measuring the element itself covers both the panel opening and the window
 * resizing, and works for any future surface that steals width.
 */
export default function useElementWidth<T extends HTMLElement>(): {
  ref: (node: T | null) => void;
  width: number;
} {
  const [width, setWidth] = useState(0);
  const observerRef = useRef<ResizeObserver | null>(null);

  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    },
    [],
  );

  const ref = useCallback((node: T | null) => {
    observerRef.current?.disconnect();

    if (!node) {
      observerRef.current = null;
      return;
    }

    setWidth(node.getBoundingClientRect().width);

    /** jsdom and older browsers without ResizeObserver still get the initial read. */
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setWidth(entry.contentRect.width);
      }
    });

    observer.observe(node);
    observerRef.current = observer;
  }, []);

  return { ref, width };
}
