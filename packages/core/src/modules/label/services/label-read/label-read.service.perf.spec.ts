import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import { ListUsedLabelsQuery } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query";
import type { DocumentBed } from "@repo/core/test-utils/document-testing";
import { bootLabelsOn } from "@repo/core/test-utils/label-testing";
import { seedStart } from "@repo/core/test-utils/start-testing";
import { afterEach, beforeEach, expect, it } from "vitest";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const TIMES = 21;

let directory: string;
let filename: string;
let bed: DocumentBed;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "verdikt-label-perf-"));
  filename = join(directory, "app.db");
});

afterEach(async () => {
  await bed.module.close();
  await rm(directory, { recursive: true, force: true });
});

async function median(work: (turn: number) => Promise<unknown>) {
  const spent: number[] = [];
  for (let turn = 0; turn < TIMES; turn += 1) {
    const start = performance.now();
    await work(turn);
    spent.push(performance.now() - start);
  }
  return spent.toSorted((a, b) => a - b)[Math.floor(TIMES / 2)] ?? Number.NaN;
}

it.each([156, 3140])(
  "reads and writes the labels of %i tasks, half of them archived, the times recorded",
  async (tasks) => {
    await (await bootLabelsOn(filename)).module.close();
    seedStart(filename, { tasks: tasks / 2 });
    bed = await bootLabelsOn(filename);
    const { queries, commands } = bed;
    const listed = await queries.execute(
      new ListTaskLabelsQuery({ orgId: null }),
    );
    const taskId = listed.tasks[0]?.taskId ?? "";

    const figures = {
      "lists the labels": await median(() =>
        queries.execute(new ListTaskLabelsQuery({ orgId: null })),
      ),
      "counts the labels used": await median(() =>
        queries.execute(new ListUsedLabelsQuery({ orgId: null })),
      ),
      "sets a label": await median((turn) =>
        commands.execute(
          new SetLabelsCommand({
            taskId,
            set: [{ key: "client", value: String(turn) }],
            remove: [],
            filledBy: null,
          }),
        ),
      ),
    };

    expect(listed.tasks).toHaveLength(tasks);
    expect(listed.tasks.every(({ labels }) => labels.length === 1)).toBe(true);
    for (const [name, value] of Object.entries(figures)) {
      recordPerfFigure({
        name: `host ${name} of ${String(tasks)} tasks (median of ${String(TIMES)})`,
        value,
      });
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(Number.POSITIVE_INFINITY);
    }
  },
);
