import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { recentPlaces, rememberPlace } from "~/lib/recent-places";

const KEY = "verdikt:recent-places";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("remembers nothing before a first visit", () => {
  expect(recentPlaces()).toEqual([]);
});

it("keeps the places visited, the last one first, each once", () => {
  rememberPlace({ taskId: "t1", sessionId: null });
  rememberPlace({ taskId: "t1", sessionId: "s1" });
  rememberPlace({ taskId: "t2", sessionId: null });
  rememberPlace({ taskId: "t1", sessionId: null });

  expect(recentPlaces()).toEqual([
    { taskId: "t1", sessionId: null },
    { taskId: "t2", sessionId: null },
    { taskId: "t1", sessionId: "s1" },
  ]);
});

it("keeps twelve places at most", () => {
  for (let index = 0; index < 15; index += 1) {
    rememberPlace({ taskId: `t${index}`, sessionId: null });
  }

  const places = recentPlaces();
  expect(places).toHaveLength(12);
  expect(places[0]).toEqual({ taskId: "t14", sessionId: null });
  expect(places.at(-1)).toEqual({ taskId: "t3", sessionId: null });
});

it("reads a corrupt list as empty, and skips what is not a place", () => {
  localStorage.setItem(KEY, "{not json");
  expect(recentPlaces()).toEqual([]);

  localStorage.setItem(KEY, JSON.stringify({ taskId: "t1" }));
  expect(recentPlaces()).toEqual([]);

  localStorage.setItem(
    KEY,
    JSON.stringify([
      { taskId: "t1", sessionId: null, extra: true },
      { taskId: 2, sessionId: null },
      { taskId: "t3" },
      null,
      { taskId: "t4", sessionId: "s4" },
    ]),
  );
  expect(recentPlaces()).toEqual([
    { taskId: "t1", sessionId: null },
    { taskId: "t4", sessionId: "s4" },
  ]);
});

it("reads and writes nothing when the storage is out of reach", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("denied");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("denied");
  });

  expect(() => {
    rememberPlace({ taskId: "t1", sessionId: null });
  }).not.toThrow();
  expect(recentPlaces()).toEqual([]);
});
