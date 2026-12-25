import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { watchPixelRatio } from "~/features/terminal/lib/pixel-ratio";

const queries = new Map<string, () => void>();
const frames: (() => void)[] = [];
let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: (_type: string, listener: () => void) => {
      queries.set(query, listener);
    },
    removeEventListener: () => {
      queries.delete(query);
    },
  }));
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames.length = 0;
  });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  queries.clear();
  frames.length = 0;
  visibility = "visible";
});

function queryChanges(): void {
  for (const listener of queries.values()) {
    listener();
  }
}

function watched(): ReturnType<typeof vi.fn> {
  const changed = vi.fn();
  onTestFinished(watchPixelRatio(changed));
  return changed;
}

function runFrames(): void {
  for (const frame of frames.splice(0)) {
    frame();
  }
}

it("reports a new ratio as soon as its resolution query stops matching", () => {
  const changed = watched();

  vi.stubGlobal("devicePixelRatio", 1);
  queryChanges();

  expect(changed).toHaveBeenCalledOnce();
});

it("reports a ratio a window resize reveals, when no query change came", () => {
  const changed = watched();

  vi.stubGlobal("devicePixelRatio", 1);
  window.dispatchEvent(new Event("resize"));

  expect(changed).toHaveBeenCalledOnce();
});

it("ignores a resize that leaves the ratio as it was", () => {
  const changed = watched();

  window.dispatchEvent(new Event("resize"));

  expect(changed).not.toHaveBeenCalled();
});

it("reports one change once, though both the query and a resize announce it", () => {
  const changed = watched();

  vi.stubGlobal("devicePixelRatio", 1);
  window.dispatchEvent(new Event("resize"));
  queryChanges();

  expect(changed).toHaveBeenCalledOnce();
});

it("keeps watching the new ratio's query after a change", () => {
  const changed = watched();

  vi.stubGlobal("devicePixelRatio", 1);
  queryChanges();
  vi.stubGlobal("devicePixelRatio", 2);
  queryChanges();

  expect(changed).toHaveBeenCalledTimes(2);
  expect([...queries.keys()]).toEqual(["(resolution: 2dppx)"]);
});

it("checks the ratio again at the first frame after the page shows again, as after a sleep", () => {
  const changed = watched();
  visibility = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));

  vi.stubGlobal("devicePixelRatio", 1);
  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));

  expect(changed).not.toHaveBeenCalled();
  runFrames();
  expect(changed).toHaveBeenCalledOnce();
});

it("hears nothing once stopped", () => {
  const changed = vi.fn();
  const stop = watchPixelRatio(changed);

  stop();
  vi.stubGlobal("devicePixelRatio", 1);
  window.dispatchEvent(new Event("resize"));
  document.dispatchEvent(new Event("visibilitychange"));
  runFrames();

  expect(changed).not.toHaveBeenCalled();
  expect(queries.size).toBe(0);
});
