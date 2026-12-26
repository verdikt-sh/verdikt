import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  WORKTREE_DB,
  type WorktreeDb,
} from "@repo/core/modules/worktree/database/worktree.tables";
import {
  type Reset,
  resetWhenExhaustive,
  taskBedResetOf,
} from "@repo/core/test-utils/bed-reset";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";

export interface SequenceBed {
  flows: FlowBed;
  runs: FlowRunRepositoryPort;
  db: FlowDb;
  service: FlowService;
  control: FlowRunControlService;
  reset: Reset;
  histories: number;
}

export interface SequenceFlows {
  flows: Readonly<Record<string, string>>;
  scripts: readonly string[];
  skills: readonly string[];
}

const SCRIPT = "#!/bin/sh\nexit 0\n";
const SETTLED_TURNS = 4;

export async function openSequenceBed({
  flows: texts,
  scripts,
  skills,
}: SequenceFlows): Promise<SequenceBed> {
  const flows = await bootFlows();
  flows.skillDisk.put(
    `${FLOW_BED_ROOT}/.claude/skills`,
    skills.map((folder) => ({ folder, text: "" })),
  );
  flows.flowDisk.put(
    `${FLOW_BED_ROOT}/.verdikt/flows`,
    Object.entries(texts).map(([name, text]) => ({ name, text })),
  );
  flows.flowDisk.putScripts(
    FLOW_BED_ROOT,
    Object.fromEntries(scripts.map((script) => [script, SCRIPT])),
  );
  const trust = flows.module.get(TrustService);
  for (const script of scripts) {
    await trust.approve({
      root: FLOW_BED_ROOT,
      script,
      content: SCRIPT,
      fingerprint: trust.fingerprintOf(SCRIPT),
    });
  }
  return {
    flows,
    runs: flows.module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY),
    db: flows.module.get<symbol, FlowDb>(FLOW_DB),
    service: flows.module.get(FlowService),
    control: flows.module.get(FlowRunControlService),
    reset: await resetWhenExhaustive(() => taskBedResetOf(flows)),
    histories: 0,
  };
}

async function storedRuns({
  db,
  runs,
}: SequenceBed): Promise<FlowRunAggregate[]> {
  const rows = await db
    .selectFrom("flow_run")
    .select("id")
    .orderBy("id")
    .execute();
  const found = await Promise.all(rows.map(({ id }) => runs.getById(id)));
  return found.flatMap((run) => (run === null ? [] : [run]));
}

function printOf(runs: readonly FlowRunAggregate[]): string {
  return JSON.stringify(
    runs.map((run) => [
      run.status,
      run.isPaused(),
      run.variantRequest()?.kind ?? null,
      run.steps.map(({ seq, status, sessionId }) => [seq, status, sessionId]),
    ]),
  );
}

export async function settledRuns(
  bed: SequenceBed,
): Promise<FlowRunAggregate[]> {
  let before = "";
  let runs: FlowRunAggregate[] = [];
  for (let quiet = 0; quiet < SETTLED_TURNS;) {
    await new Promise((resolve) => setImmediate(resolve));
    runs = await storedRuns(bed);
    const now = printOf(runs);
    quiet = now === before ? quiet + 1 : 0;
    before = now;
  }
  return runs;
}

export async function launchedFlow(
  bed: SequenceBed,
  flow: string,
): Promise<string> {
  bed.histories += 1;
  const id = `0190a3c2-7b1e-7c00-8000-${String(bed.histories).padStart(12, "0")}`;
  await createFlowTask(bed.flows, {
    inputs: null,
    from: "base",
    startRef: null,
    orgId: null,
    id,
    prompt: `/${flow}`,
    session: firstSessionOf(id, { model: "opus", effort: "high" }),
  });
  return id;
}

export async function forgetRuns(bed: SequenceBed): Promise<void> {
  await settledRuns(bed);
  await bed.flows.module
    .get<symbol, WorktreeDb>(WORKTREE_DB, { strict: false })
    .deleteFrom("lane_worktree")
    .execute();
  await bed.db.deleteFrom("flow_run").execute();
  await bed.reset();
}
