import { expect, it, vi } from "vitest";

import { reportSource } from "~/features/command-menu/lib/report-source";
import { search } from "~/lib/match";
import { onPageAsk } from "~/lib/problem-report-ask";

const ANYWHERE = { onScreen: null };
const ON_A_SESSION = {
  onScreen: { taskId: "task", sessionId: "session" },
};

function found(
  query: string,
  at: Parameters<typeof reportSource>[0] = ANYWHERE,
) {
  const source = reportSource(at);
  return search(source, query).hits.map((hit) => source.present(hit));
}

it.each(["report", "problem"])(
  "finds the two ways to report by %j",
  (query) => {
    expect(found(query).map(({ name, end }) => [name.text, end])).toEqual([
      ["Report a problem…", { kind: "note", text: "Help" }],
      ["Copy diagnostics", { kind: "note", text: "Help" }],
    ]);
  },
);

it.each(["copy diag", "diagnostics"])(
  "finds the diagnostics by %j",
  (query) => {
    expect(found(query).map(({ name }) => name.text)).toEqual([
      "Copy diagnostics",
    ]);
  },
);

it("offers to report the session on screen", () => {
  const rows = found("report", ON_A_SESSION).map(({ name, end }) => [
    name.text,
    end,
  ]);
  expect(rows).toHaveLength(3);
  expect(rows).toContainEqual([
    "Report a problem with this session…",
    { kind: "note", text: "Session" },
  ]);
});

it.each([
  ["diagnostics", "copy-diagnostics", "stayed"],
  ["report a problem…", "report", "opened"],
])("asks for what %j names", async (query, ask, outcome) => {
  const asked = vi.fn();
  const opener = document.createElement("textarea");
  const stop = onPageAsk(asked);

  const ran = await found(query)[0]?.run({
    go: () => Promise.resolve("navigated"),
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("navigated"),
    opener,
  });
  stop();

  expect(ran).toBe(outcome);
  expect(asked).toHaveBeenCalledExactlyOnceWith(ask, {
    failure: null,
    anchor: null,
    sessionId: null,
    opener,
  });
});

it("stays out of the menu at rest", () => {
  expect(reportSource(ANYWHERE).resting).toEqual([]);
});
