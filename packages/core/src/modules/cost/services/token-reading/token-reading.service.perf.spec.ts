import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { TOKEN_SOURCES } from "@repo/core/modules/cost/adapters/token-source/token-source.port";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import { CostCatchUpService } from "@repo/core/modules/cost/services/cost-catch-up/cost-catch-up.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { SessionSubagentEndedEvent } from "@repo/core/modules/session/domain/session/session-subagent-ended.event";
import {
  claudeReplyLine,
  claudeTokenSource,
  costPlace,
  replyTokens,
  startCostSession,
} from "@repo/core/test-utils/cost-testing";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, expect, it } from "vitest";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const REPLIES = 60_000;
const REPLIES_PER_TASK = 19;
const READ = 3000;
const RUNS = 21;
const SUBAGENTS = 300;
const SUBAGENT_REPLIES = 200;
const SUBAGENT_EVERY_MS = 60 * 60 * 1000;
const SECOND = 1000;
const MINUTE = 60_000;
const START = new Date("2026-12-01T00:00:00.000Z");
const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

let bed: FlowBed;
let root: string;
let file: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "verdikt-cost-perf-"));
  file = join(root, "conversation.jsonl");
  bed = await bootFlows({
    imports: [CoreCostModule],
    overrides: [
      {
        provide: TOKEN_SOURCES,
        useValue: { claude: claudeTokenSource(), codex: null },
      },
    ],
  });
  bed.clock.set(new Date("2026-12-24T12:00:00.000Z"));
  await bed.module.get(CostCatchUpService).run();
  await startCostSession(bed.module, {
    id: SESSION,
    taskId: TASK,
    conversationId: "4b1f6c1e-2c4d-4e5f-8a9b-000000000001",
    conversationFile: file,
    startedAt: START,
  });
});

afterEach(async () => {
  await bed.module.close();
  await rm(root, { recursive: true, force: true });
});

function costs(): CostEntryRepositoryPort {
  return bed.module.get<symbol, CostEntryRepositoryPort>(COST_ENTRY_REPOSITORY);
}

async function timed(work: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await work();
  return performance.now() - start;
}

async function readAfter(ids: readonly string[]): Promise<number> {
  await appendFile(
    file,
    ids.map((id) => claudeReplyLine(replyTokens({ id }))).join(""),
  );
  return timed(() => {
    bed.events.publish(new SessionSubagentEndedEvent(TASK, SESSION));
    return bed.module.get(CostQueueService).settled();
  });
}

function median(values: readonly number[]): number {
  return (
    values.toSorted((one, other) => one - other)[
      Math.floor(values.length / 2)
    ] ?? Number.NaN
  );
}

it(`records one reply after ${String(REPLIES)} others, and reads a conversation of ${String(READ)}, their times recorded`, async () => {
  await costs().save(
    Array.from({ length: REPLIES }, (_, index) => {
      const task = String(Math.floor(index / REPLIES_PER_TASK));
      return CostEntryAggregate.record({
        place: costPlace({ taskId: `task-${task}`, sessionId: `of-${task}` }),
        reply: replyTokens({
          id: `kept-${String(index)}`,
          at: new Date(START.getTime() + (index % 30_000) * MINUTE),
        }),
      });
    }),
  );

  const one: number[] = [];
  for (let run = 0; run < RUNS; run += 1) {
    one.push(await readAfter([`claude:one-${String(run)}`]));
  }
  const long = await readAfter(
    Array.from({ length: READ }, (_, index) => `claude:long-${String(index)}`),
  );

  await expect(costs().getById("claude:one-0")).resolves.not.toBeNull();
  await expect(
    costs().getById(`claude:long-${String(READ - 1)}`),
  ).resolves.not.toBeNull();
  recordPerfFigure({
    name: `Cost: one reply recorded after ${String(REPLIES)} (median of ${String(RUNS)})`,
    value: median(one),
  });
  recordPerfFigure({
    name: `Cost: a conversation of ${String(READ)} replies read (one run)`,
    value: long,
  });
  expect(median(one)).toBeGreaterThan(0);
  expect(long).toBeGreaterThan(0);
});

it(`catches up a conversation of ${String(SUBAGENTS)} subagents, its time and the longest wait of the host recorded`, async () => {
  const folder = join(root, "conversation", "subagents");
  await mkdir(folder, { recursive: true });
  await writeFile(file, claudeReplyLine(replyTokens({ id: "claude:main" })));
  await inBatches(
    Array.from({ length: SUBAGENTS }, (_, index) => String(index)),
    {
      size: FILE_READS_AT_ONCE,
      map: (agent) =>
        writeFile(
          join(folder, `agent-${agent}.jsonl`),
          Array.from({ length: SUBAGENT_REPLIES }, (_, index) =>
            claudeReplyLine(
              replyTokens({
                id: `claude:${agent}-${String(index)}`,
                at: new Date(
                  START.getTime() +
                    Number(agent) * SUBAGENT_EVERY_MS +
                    index * SECOND,
                ),
              }),
            ),
          ).join(""),
        ),
    },
  );
  const waits = monitorEventLoopDelay({ resolution: 5 });

  waits.enable();
  const took = await timed(() => bed.module.get(CostCatchUpService).run());
  waits.disable();

  await expect(costs().findAll()).resolves.toHaveLength(
    SUBAGENTS * SUBAGENT_REPLIES + 1,
  );
  recordPerfFigure({
    name: `Cost: ${String(SUBAGENTS)} subagents of ${String(SUBAGENT_REPLIES)} replies caught up (one run)`,
    value: took,
  });
  recordPerfFigure({
    name: "Cost: wait of the host during that catch-up (p99)",
    value: waits.percentile(99) / 1e6,
  });
  expect(took).toBeGreaterThan(0);
  expect(waits.max).toBeGreaterThan(0);
});
