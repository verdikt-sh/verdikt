import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  endWaking,
  endWakingAtLatest,
  readSessionWaking,
  startWaking,
} from "~/hooks/use-session-waking";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  endWaking(SESSION_ID);
  vi.useRealTimers();
});

it("ends a wake ten seconds after its terminal opened when the program drew nothing", () => {
  startWaking(SESSION_ID);
  vi.advanceTimersByTime(60_000);
  expect(readSessionWaking(SESSION_ID)).toBe(true);

  endWakingAtLatest(SESSION_ID);
  vi.advanceTimersByTime(9000);
  expect(readSessionWaking(SESSION_ID)).toBe(true);

  vi.advanceTimersByTime(1000);
  expect(readSessionWaking(SESSION_ID)).toBe(false);
});

it("does not end a wake with the time an earlier one had left", () => {
  startWaking(SESSION_ID);
  endWakingAtLatest(SESSION_ID);
  vi.advanceTimersByTime(9000);
  endWaking(SESSION_ID);
  startWaking(SESSION_ID);

  vi.advanceTimersByTime(60_000);

  expect(readSessionWaking(SESSION_ID)).toBe(true);
});
