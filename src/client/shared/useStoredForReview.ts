import { useCallback, useState } from 'react';

function readAll<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, T>;
  } catch {
    return {};
  }
}

export function useStoredForReview<T>(key: string, reviewKey: string, empty: T) {
  const [value, setValue] = useState<T>(() => readAll<T>(key)[reviewKey] ?? empty);
  const update = useCallback(
    (change: (current: T) => T) =>
      setValue((current) => {
        const next = change(current);
        try {
          localStorage.setItem(key, JSON.stringify({ ...readAll(key), [reviewKey]: next }));
        } catch {}
        return next;
      }),
    [key, reviewKey],
  );
  return [value, update] as const;
}
