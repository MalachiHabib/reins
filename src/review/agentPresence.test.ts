import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { atWork, IDLE, isListening, isWorking } from '@/review/agentPresence';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('keeps when the work began, and stops once it has been quiet for a while', () => {
  expect(isWorking(IDLE)).toBe(false);
  const started = atWork(IDLE);
  vi.advanceTimersByTime(2 * 60_000);
  const still = atWork(started);
  expect(still.workingSince).toBe(started.workingSince);

  vi.advanceTimersByTime(3 * 60_000 - 1);
  expect(isWorking(still)).toBe(true);
  vi.advanceTimersByTime(1);
  expect(isWorking(still)).toBe(false);
  expect(atWork(still).workingSince).not.toBe(started.workingSince);
});

it('is listening for a few seconds after it last said so', () => {
  const lastListeningAt = Date.now();
  expect(isListening(lastListeningAt)).toBe(true);
  vi.advanceTimersByTime(5000);
  expect(isListening(lastListeningAt)).toBe(false);
});
