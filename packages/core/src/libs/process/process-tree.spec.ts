import {
  expandTree,
  orphanParents,
  orphansIn,
  protectedProcesses,
  signalTargets,
  type ProcessRow,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";
import { describe, expect, it } from "vitest";

const NOTHING_PROTECTED = { pids: new Set<number>(), pgids: new Set([0, 1]) };

function row(
  pid: number,
  link: { ppid?: number; pgid?: number; start?: number; zombie?: boolean } = {},
): ProcessRow {
  return {
    pid,
    ppid: link.ppid ?? 1,
    pgid: link.pgid ?? pid,
    startedAtSeconds: link.start ?? 100,
    isZombie: link.zombie ?? false,
  };
}

function tree(pid: number, members: [number, number][] = []): ProcessTree {
  return {
    root: { pid, startedAtSeconds: 100 },
    members: members.map(([memberPid, memberStart]) => ({
      pid: memberPid,
      startedAtSeconds: memberStart,
    })),
  };
}

function pidsOf(rows: readonly ProcessRow[]): number[] {
  return rows.map((entry) => entry.pid).toSorted((a, b) => a - b);
}

describe("expandTree", () => {
  it("finds the root, its group and every descendant", () => {
    const expanded = expandTree({
      rows: [
        row(10),
        row(11, { ppid: 10, pgid: 10 }),
        row(12, { ppid: 11 }),
        row(13, { ppid: 12, pgid: 12 }),
        row(50),
      ],
      tree: tree(10),
      protection: NOTHING_PROTECTED,
    });

    expect(pidsOf(expanded.rows)).toEqual([10, 11, 12, 13]);
    expect(expanded.groups).toEqual([10]);
  });

  it("does not mistake a reused pid for the root", () => {
    const expanded = expandTree({
      rows: [
        row(10, { start: 900 }),
        row(11, { ppid: 10, pgid: 10, start: 900 }),
      ],
      tree: tree(10),
      protection: NOTHING_PROTECTED,
    });

    expect(expanded.rows).toEqual([]);
    expect(expanded.groups).toEqual([]);
  });

  it("keeps a member after its parent died and it was reparented", () => {
    const expanded = expandTree({
      rows: [row(12), row(13, { ppid: 12, pgid: 12 })],
      tree: tree(10, [[12, 100]]),
      protection: NOTHING_PROTECTED,
    });

    expect(pidsOf(expanded.rows)).toEqual([12, 13]);
    expect(expanded.groups).toEqual([12]);
  });

  it("trusts a group whose leader died only through a recorded member", () => {
    const rows = [row(11, { pgid: 10 }), row(14, { pgid: 10 })];

    expect(
      pidsOf(
        expandTree({
          rows,
          tree: tree(10, [[11, 100]]),
          protection: NOTHING_PROTECTED,
        }).rows,
      ),
    ).toEqual([11, 14]);
    expect(
      expandTree({ rows, tree: tree(10), protection: NOTHING_PROTECTED }).rows,
    ).toEqual([]);
  });

  it("skips a group member older than the root", () => {
    const expanded = expandTree({
      rows: [row(10), row(9, { pgid: 10, start: 50 })],
      tree: tree(10),
      protection: NOTHING_PROTECTED,
    });

    expect(pidsOf(expanded.rows)).toEqual([10]);
    expect(expanded.groups).toEqual([]);
  });

  it("drops zombies but follows a zombie leader's group", () => {
    const expanded = expandTree({
      rows: [row(10, { zombie: true }), row(11, { pgid: 10 })],
      tree: tree(10),
      protection: NOTHING_PROTECTED,
    });

    expect(pidsOf(expanded.rows)).toEqual([11]);
    expect(expanded.tree.members).toEqual([{ pid: 11, startedAtSeconds: 100 }]);
  });

  it("never reaches a protected process or group", () => {
    const expanded = expandTree({
      rows: [row(10, { pgid: 20 }), row(20), row(21, { pgid: 20 })],
      tree: tree(10),
      protection: { pids: new Set([20]), pgids: new Set([0, 1, 20]) },
    });

    expect(pidsOf(expanded.rows)).toEqual([10]);
    expect(expanded.groups).toEqual([]);
  });

  it("never reaches launchd", () => {
    const expanded = expandTree({
      rows: [row(1, { ppid: 0 }), row(10)],
      tree: tree(10, [[1, 100]]),
      protection: NOTHING_PROTECTED,
    });

    expect(pidsOf(expanded.rows)).toEqual([10]);
  });
});

describe("protectedProcesses", () => {
  it("protects the process and its ancestors, with their groups", () => {
    const protection = protectedProcesses(
      [
        row(1, { ppid: 0 }),
        row(5),
        row(6, { ppid: 5 }),
        row(7, { ppid: 6, pgid: 6 }),
        row(8, { ppid: 7 }),
      ],
      7,
    );

    expect([...protection.pids].toSorted((a, b) => a - b)).toEqual([
      1, 5, 6, 7,
    ]);
    expect([...protection.pgids].toSorted((a, b) => a - b)).toEqual([
      0, 1, 5, 6,
    ]);
  });
});

describe("orphanParents", () => {
  it("counts launchd and every ancestor of the process as taking in orphans, as systemd --user does under GNOME", () => {
    const rows = [
      row(1, { ppid: 0 }),
      row(4429, { ppid: 1 }),
      row(4878, { ppid: 4429 }),
      row(7, { ppid: 4878 }),
    ];

    expect(orphanParents(protectedProcesses(rows, 7), 7)).toEqual(
      new Set([1, 4429, 4878]),
    );
  });

  it("still counts launchd when the process is missing from the table", () => {
    expect(orphanParents(protectedProcesses([], 7), 7)).toEqual(new Set([1]));
  });
});

describe("orphansIn", () => {
  it("names what lost its parent, with what runs under it, and nothing the root still holds", () => {
    const rows = [
      row(10),
      row(11, { ppid: 10, pgid: 10 }),
      row(12, { ppid: 11 }),
      row(20, { pgid: 10 }),
      row(21, { ppid: 20, pgid: 10 }),
    ];

    expect(pidsOf(orphansIn({ rows, tree: tree(10) }))).toEqual([20, 21]);
  });

  it.each([
    { title: "is gone", root: [] },
    { title: "left its pid to another process", root: [row(10, { start: 9 })] },
  ])("names nothing when the root $title", ({ root }) => {
    const rows = [...root, row(20, { pgid: 10 })];

    expect(orphansIn({ rows, tree: tree(10) })).toEqual([]);
  });
});

describe("signalTargets", () => {
  const single = { root: { pid: 10, startedAtSeconds: 100 }, members: [] };

  it("signals each group once, then the rows outside any group", () => {
    const rows = [
      row(10),
      row(11, { ppid: 10, pgid: 10 }),
      row(20, { ppid: 10, pgid: 99 }),
    ];

    expect(signalTargets({ rows, groups: [10], tree: single })).toEqual([
      { pgid: 10 },
      { pid: 20 },
    ]);
  });

  it("targets nothing when nothing is left", () => {
    expect(signalTargets({ rows: [], groups: [], tree: single })).toEqual([]);
  });
});
