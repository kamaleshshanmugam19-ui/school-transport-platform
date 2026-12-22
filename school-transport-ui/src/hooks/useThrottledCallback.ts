import { useCallback, useEffect, useRef } from 'react';

/** Throttles rapid repeated button/simulator triggers while always invoking the latest callback. */
export function useThrottledCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  cooldownMs = 350,
): (...args: Args) => void {
  const callbackRef = useRef(callback);
  const lastRunRef = useRef(0);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  return useCallback(
    (...args: Args) => {
      const now = Date.now();
      if (now - lastRunRef.current < cooldownMs) return;
      lastRunRef.current = now;
      callbackRef.current(...args);
    },
    [cooldownMs],
  );
}
