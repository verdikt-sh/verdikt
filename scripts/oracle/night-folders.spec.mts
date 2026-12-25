import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { removeOldNights, stampOf } from "./night-folders.mts";
import { writeJson } from "./night-task.mts";

const out = realpathSync(mkdtempSync(join(tmpdir(), "folders-spec-")));
after(() => {
  rmSync(out, { recursive: true, force: true });
});

const NOW = new Date(2026, 11, 22, 1, 0, 0);

function daysAgo(days: number): string {
  return stampOf(new Date(2026, 11, 22 - days, 1, 0, 0));
}

function night(name: string, reported: string): void {
  writeJson(join(out, name, "report.json"), { night: reported });
}

describe("removeOldNights", () => {
  test("removes only the old folders a night wrote", () => {
    night(daysAgo(20), daysAgo(20));
    night(daysAgo(15), daysAgo(15));
    night(daysAgo(13), daysAgo(13));
    night("notes", "notes");
    night(daysAgo(30), "something else");
    mkdirSync(join(out, daysAgo(40)));
    symlinkSync(join(out, daysAgo(13)), join(out, daysAgo(50)));
    const kept = [daysAgo(13), "notes", daysAgo(30), daysAgo(40), daysAgo(50)];

    assert.deepEqual(
      removeOldNights(out, NOW).toSorted((a, b) => a.localeCompare(b)),
      [daysAgo(20), daysAgo(15)],
    );
    assert.deepEqual(
      readdirSync(out).toSorted((a, b) => a.localeCompare(b)),
      kept.toSorted((a, b) => a.localeCompare(b)),
    );
  });
});
