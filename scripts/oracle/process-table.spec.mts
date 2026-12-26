import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  ownedProcesses,
  parseProcessTable,
  type ProcessEntry,
} from "./process-table.mts";

function entry(pid: number, changes: Partial<ProcessEntry> = {}): ProcessEntry {
  return { pid, ppid: 1, pgid: pid, start: "a", rssBytes: 1, ...changes };
}

function pidsOf(entries: readonly ProcessEntry[]): number[] {
  return entries.map(({ pid }) => pid).toSorted((a, b) => a - b);
}

describe("process table", () => {
  test("reads a line of ps and leaves out the zombies", () => {
    const text = [
      "  10     1    10   2048 Ss   Tue Dec 22 18:16:11 2026    ",
      "  11    10    10      0 Z+   Tue Dec 22 18:16:12 2026    ",
    ].join("\n");

    assert.deepEqual(parseProcessTable(text), [
      {
        pid: 10,
        ppid: 1,
        pgid: 10,
        rssBytes: 2048 * 1024,
        start: "Tue Dec 22 18:16:11 2026",
      },
    ]);
  });

  test("owns the children of a child, whatever their group", () => {
    const table = [
      entry(10),
      entry(11, { ppid: 10 }),
      entry(12, { ppid: 11 }),
      entry(20),
    ];

    assert.deepEqual(pidsOf(ownedProcesses([entry(10)], table)), [10, 11, 12]);
  });

  test("still owns an orphan of a group it started, or one it saw before", () => {
    const seen = entry(12, { pgid: 99 });
    const table = [entry(11, { pgid: 10 }), seen, entry(20)];

    assert.deepEqual(
      pidsOf(ownedProcesses([entry(10), seen], table)),
      [11, 12],
    );
  });

  test("never owns a stranger that took the pid of a dead child", () => {
    const table = [entry(12, { pgid: 5, start: "later" })];

    assert.deepEqual(ownedProcesses([entry(12, { pgid: 10 })], table), []);
  });
});
