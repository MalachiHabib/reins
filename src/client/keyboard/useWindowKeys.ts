import { useEffect, useRef } from 'react';

export function useWindowKeys(
  onKey: (event: KeyboardEvent) => void,
  { isOn = true, isFirst = false }: { isOn?: boolean; isFirst?: boolean } = {},
): void {
  const latest = useRef(onKey);
  latest.current = onKey;
  useEffect(() => {
    if (!isOn) return;
    const handle = (event: KeyboardEvent) => latest.current(event);
    window.addEventListener('keydown', handle, isFirst);
    return () => window.removeEventListener('keydown', handle, isFirst);
  }, [isOn, isFirst]);
}

export const isWithin = (target: EventTarget | null, selector: string): boolean =>
  target instanceof Element && target.closest(selector) !== null;
