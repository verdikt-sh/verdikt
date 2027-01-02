import { afterEach, expect, it, vi } from "vitest";

import {
  askWake,
  dropWake,
  keepWakeOf,
  onWakeAsked,
  takeWake,
} from "~/lib/session-wake";

const SESSION = "0190a4c0-0000-7000-9000-000000000001";
const OTHER = "0190a4c0-0000-7000-9000-000000000002";

afterEach(() => {
  vi.useRealTimers();
  takeWake(SESSION);
  takeWake(OTHER);
});

it("gives a wake that was asked once, to the session it was asked for", () => {
  askWake(SESSION);

  expect(takeWake(OTHER)).toBe(false);
  expect(takeWake(SESSION)).toBe(true);
  expect(takeWake(SESSION)).toBe(false);
});

it("gives no wake that nobody asked", () => {
  expect(takeWake(SESSION)).toBe(false);
});

it("drops a wake nobody took in time, so a later look at the session never wakes it", () => {
  vi.useFakeTimers();
  askWake(SESSION);

  vi.advanceTimersByTime(5001);

  expect(takeWake(SESSION)).toBe(false);
});

it("drops the wake asked for a session once the user moved on to another row", () => {
  askWake(SESSION);

  keepWakeOf(OTHER);

  expect(takeWake(SESSION)).toBe(false);
});

it("drops the wake asked for a session once nothing is selected", () => {
  askWake(SESSION);

  keepWakeOf(null);

  expect(takeWake(SESSION)).toBe(false);
});

it("keeps the wake asked for the session that stays selected", () => {
  askWake(SESSION);

  keepWakeOf(SESSION);

  expect(takeWake(SESSION)).toBe(true);
});

it("keeps one wake, the last one asked", () => {
  askWake(SESSION);
  askWake(OTHER);

  expect(takeWake(SESSION)).toBe(false);
  expect(takeWake(OTHER)).toBe(true);
});

it("tells who listens that a wake was asked, until they stop listening", () => {
  const heard = vi.fn<() => void>();
  const stop = onWakeAsked(heard);

  askWake(SESSION);
  stop();
  askWake(OTHER);

  expect(heard).toHaveBeenCalledTimes(1);
});

it("drops the wake asked for a session once it is turned off or archived", () => {
  askWake(SESSION);

  dropWake(SESSION);

  expect(takeWake(SESSION)).toBe(false);
});

it("refuses a wake asked by a click made before the session was turned off, even when it arrives after", () => {
  vi.useFakeTimers();
  const clicked = Date.now();
  vi.advanceTimersByTime(100);
  dropWake(SESSION);
  vi.advanceTimersByTime(200);

  askWake(SESSION, clicked);

  expect(takeWake(SESSION)).toBe(false);
});

it("still gives a wake asked after the session was turned off", () => {
  vi.useFakeTimers();
  dropWake(SESSION);
  vi.advanceTimersByTime(1);

  askWake(SESSION);

  expect(takeWake(SESSION)).toBe(true);
});

it("keeps the wake asked for another session when one is turned off", () => {
  askWake(OTHER);

  dropWake(SESSION);

  expect(takeWake(OTHER)).toBe(true);
});
