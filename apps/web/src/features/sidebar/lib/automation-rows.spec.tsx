import type { Automation, Occurrence, Task } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  automation,
  occurrence,
  triggeredAutomation,
} from "~/__tests__/automations";
import {
  automationRows,
  rowShowing,
} from "~/features/sidebar/lib/automation-rows";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";

const PAUSE: Automation["pause"] = {
  reason: "flow-missing",
  inputs: [],
  problem: null,
};

function task(id: string): Task {
  return {
    id,
    title: id,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "client-reports",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/w",
      failure: null,
    },
    state: "on",
  };
}

function run(id: string, status: Occurrence["status"] = "done"): Occurrence {
  return occurrence({ id, status, task: { id, place: "live" } });
}

function named(name: string, changes: Partial<Automation> = {}): Automation {
  return automation({ id: name, name, ...changes });
}

function rowsOf(
  automations: readonly Automation[],
  folded: readonly string[] = [],
): TreeRow[] {
  const ids = automations.flatMap(({ runs }) =>
    runs.flatMap(({ task: made }) => (made === null ? [] : [made.id])),
  );
  return automationRows(automations, {
    tasks: new Map(ids.map((id) => [id, task(id)])),
    taskRuns: [],
    folded: new Set(folded),
    isOff: () => false,
    first: false,
  });
}

function keys(rows: readonly TreeRow[]): string[] {
  return rows.map(({ key }) => key);
}

function marksOf(rows: readonly TreeRow[]): (string | null)[] {
  return rows.flatMap((row) =>
    row.kind === "group" || row.kind === "automation" ? [row.mark] : [],
  );
}

function waitsOf(rows: readonly TreeRow[]): (readonly string[] | null)[] {
  return rows.flatMap((row) =>
    row.kind === "group" || row.kind === "automation"
      ? [row.waits?.taskIds ?? null]
      : [],
  );
}

describe("the Automations group", () => {
  it("is not there without an automation to show", () => {
    expect(rowsOf([])).toEqual([]);
    expect(rowsOf([named("a", { enabled: false })])).toEqual([]);
  });

  it("lists by name what is on, and what is off with a run to see", () => {
    const rows = rowsOf([
      named("Morning videos"),
      named("Check the links", { enabled: false, runs: [run("r1")] }),
      named("Old one", { enabled: false }),
    ]);

    expect(keys(rows)).toEqual([
      "label:automations",
      "automation:Check the links",
      "task:r1",
      "automation:Morning videos",
    ]);
  });

  it("shows five runs, then how many are left", () => {
    const runs = ["1", "2", "3", "4", "5", "6", "7"].map((id) => run(id));
    const rows = rowsOf([named("a", { runs })]);

    expect(keys(rows).slice(2)).toEqual([
      "task:1",
      "task:2",
      "task:3",
      "task:4",
      "task:5",
      "more-runs:a",
    ]);
    expect(rows.at(-1)).toMatchObject({ kind: "more-runs", count: 2 });
  });

  it("keeps what the runs out of sight wait for on what hides them", () => {
    const runs = ["1", "2", "3", "4", "5", "6"].map((id) => run(id));
    const all = ["1", "2", "3", "4", "5", "6"];

    expect(waitsOf(rowsOf([named("a", { runs })]))).toEqual([null, ["6"]]);
    expect(waitsOf(rowsOf([named("a", { runs })], ["automation:a"]))).toEqual([
      null,
      all,
    ]);
    expect(
      waitsOf(rowsOf([named("a", { runs })], ["label:automations"])),
    ).toEqual([all]);
  });

  it("gives a held run its own row, and a started one none until its task is listed", () => {
    const held = occurrence({ id: "h", status: "held" });
    const rows = automationRows(
      [named("a", { runs: [held, run("late", "working")] })],
      {
        tasks: new Map(),
        taskRuns: [],
        folded: new Set(),
        isOff: () => false,
        first: true,
      },
    );

    expect(keys(rows)).toEqual([
      "label:automations",
      "automation:a",
      "occurrence:h",
    ]);
  });
});

describe("the marks", () => {
  const LISTED = [
    named("a", { runs: [run("1", "failed"), run("2", "waiting")] }),
    named("b", { pause: PAUSE }),
  ];

  it("stay on the rows of the runs while these are seen", () => {
    expect(marksOf(rowsOf(LISTED))).toEqual([null, null, null]);
  });

  it("move to the automation once it is folded, the most urgent first", () => {
    expect(marksOf(rowsOf(LISTED, ["automation:a"]))).toEqual([
      null,
      "asks",
      null,
    ]);
  });

  it("move to the group once it is folded", () => {
    expect(marksOf(rowsOf(LISTED, ["label:automations"]))).toEqual(["asks"]);
    expect(
      marksOf(
        rowsOf(
          [
            named("a", { runs: [run("1", "failed")] }),
            named("b", { pause: PAUSE }),
          ],
          ["label:automations"],
        ),
      ),
    ).toEqual(["paused"]);
  });

  it("tell of a run left out of the five shown", () => {
    const runs = [
      ...["1", "2", "3", "4", "5"].map((id) => run(id)),
      run("6", "failed"),
    ];

    expect(marksOf(rowsOf([named("a", { runs })]))).toEqual([null, "failed"]);
  });

  it("mark an automation that is on and whose repository is not here", () => {
    const rows = rowsOf([named("a", { repoMissing: true, runs: [run("1")] })]);

    expect(rows[1]).toMatchObject({
      kind: "automation",
      pause: { reason: "repo-missing" },
    });
  });

  it("tell of a trigger that stopped, on its row and on the group folded over it", () => {
    const stopped = triggeredAutomation({
      stop: {
        reason: "key-refused",
        since: "2026-12-26T08:00:00Z",
        problem: null,
      },
    });

    expect(rowsOf([stopped])[1]).toMatchObject({
      kind: "automation",
      stop: { reason: "key-refused" },
    });
    expect(marksOf(rowsOf([stopped], ["label:automations"]))).toEqual([
      "stopped",
    ]);
  });

  it("say nothing of a pause while the automation is off", () => {
    const rows = rowsOf([
      named("a", { enabled: false, pause: PAUSE, runs: [run("1")] }),
    ]);

    expect(rows[1]).toMatchObject({ kind: "automation", pause: null });
  });
});

describe("the row that shows what is open", () => {
  const AUTOMATIONS = [named("a", { runs: [run("1")] })];
  const about = {
    automations: AUTOMATIONS,
    runs: new Set(["1"]),
    tasks: new Set(["t"]),
  };

  it("is the run for its task and for every session of it", () => {
    const rows = rowsOf(AUTOMATIONS);

    expect(rowShowing(rows, { ...about, key: "task:1" })).toBe("task:1");
    expect(rowShowing(rows, { ...about, key: "session:1/s" })).toBe("task:1");
  });

  it("is the closest row left once it is folded", () => {
    expect(
      rowShowing(rowsOf(AUTOMATIONS, ["automation:a"]), {
        ...about,
        key: "session:1/s",
      }),
    ).toBe("automation:a");
    expect(
      rowShowing(rowsOf(AUTOMATIONS, ["label:automations"]), {
        ...about,
        key: "task:1",
      }),
    ).toBe("label:automations");
  });
});
