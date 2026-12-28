import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import type { CostReportAsk } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { GetCostReportQuery } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query";
import { GetTaskCostQuery } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query";
import { ListCostChoicesQuery } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.query";
import { copyTask, saveCosts } from "@repo/core/test-utils/cost-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { queriesOn } from "@repo/core/test-utils/query-count";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, expect, it } from "vitest";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const RUNS = 21;
const SESSIONS_PER_TASK = 3;
const EVERY_MS = 44_000;
const TABLES = ["cost_place", "cost_slot", "cost_entry", "cost_gap", "task"];
const TASK = documentTaskId(1);
const RANGE = {
  from: "2026-12-01T00:00:00.000Z",
  to: "2027-01-01T00:00:00.000Z",
};
const PREVIOUS = { from: "2026-11-01T00:00:00.000Z", to: RANGE.from };
const ASK: CostReportAsk = {
  space: { kind: "mine" },
  timeZone: "Europe/Paris",
  range: RANGE,
  previous: PREVIOUS,
  by: "task",
  thenBy: null,
  filters: [],
};

let bed: DocumentBed;

beforeEach(async () => {
  bed = await bootDocuments({
    imports: [...soloServerModules(), CoreCostModule],
  });
  bed.clock.set(new Date(RANGE.to));
  await bed.createTask({ index: 1, title: "Task 1", orgId: null });
});

afterEach(async () => {
  await bed.module.close();
});

async function saveWork({
  tasks,
  replies,
}: {
  tasks: number;
  replies: number;
}): Promise<void> {
  await copyTask(bed.module, {
    taskId: TASK,
    copies: Array.from({ length: tasks - 1 }, (_, index) =>
      documentTaskId(index + 2),
    ),
  });
  await saveCosts(
    bed.module,
    Array.from({ length: replies }, (_, index) => {
      const task = index % tasks;
      const session = Math.floor(index / tasks) % SESSIONS_PER_TASK;
      return {
        id: String(index),
        usd: 1,
        at: new Date(Date.parse(RANGE.to) - (index + 1) * EVERY_MS),
        place: {
          taskId: documentTaskId(task + 1),
          sessionId: `${String(task)}-${String(session)}`,
        },
      };
    }),
  );
}

async function medianOf(work: () => Promise<unknown>): Promise<number> {
  const times: number[] = [];
  for (let run = 0; run < RUNS; run += 1) {
    const start = performance.now();
    await work();
    times.push(performance.now() - start);
  }
  return (
    times.toSorted((one, other) => one - other)[Math.floor(RUNS / 2)] ??
    Number.NaN
  );
}

function report(ask: Partial<CostReportAsk> = {}) {
  return bed.queries.execute(new GetCostReportQuery({ ...ASK, ...ask }));
}

it.each([
  { tasks: 157, replies: 3000 },
  { tasks: 3140, replies: 60_000 },
])(
  "reports the costs of $tasks tasks and $replies replies, its times recorded",
  async ({ tasks, replies }) => {
    await saveWork({ tasks, replies });
    const size = `of ${String(tasks)} tasks, ${String(replies)} replies (median of ${String(RUNS)})`;
    const { rows } = await report();
    expect(rows).toHaveLength(tasks);
    const asked = await queriesOn(TABLES, () => report());

    const figures = {
      [`Cost: report by task ${size}`]: await medianOf(() => report()),
      [`Cost: report by day ${size}`]: await medianOf(() =>
        report({ by: "day" }),
      ),
      [`Cost: choices of the filters ${size}`]: await medianOf(() =>
        bed.queries.execute(
          new ListCostChoicesQuery({
            space: ASK.space,
            timeZone: ASK.timeZone,
            range: RANGE,
          }),
        ),
      ),
      [`Cost: one task ${size}`]: await medianOf(() =>
        bed.queries.execute(new GetTaskCostQuery({ taskId: TASK })),
      ),
    };

    expect(asked.length).toBeLessThan(tasks / 5);
    for (const [name, value] of Object.entries(figures)) {
      recordPerfFigure({ name, value });
      expect(value).toBeGreaterThan(0);
    }
  },
);
