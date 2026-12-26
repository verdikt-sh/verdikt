import { FlowVariantEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-ended.event";
import { FlowVariantKeepRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-keep-requested.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type KeepRule,
  type VariantStep,
  type VariantPlace,
} from "@repo/core/modules/flow/flow.service";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import { InMemoryVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/in-memory-variant-disk.adapter";
import { NodeVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/node-variant-disk.adapter";
import { VARIANT_DISK_PORT } from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  type FlowBed,
  type FlowBedOptions,
} from "@repo/core/test-utils/flow-testing";
import { seedFlowRun } from "@repo/core/test-utils/script-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { expect, type MockInstance, vi } from "vitest";

export { variantDirOf } from "@repo/sdk/variant-path";

export const VARIANT_TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
export const VARIANT_RUN_ID = "0190a3c2-7b1e-7c00-8000-0000000000a1";

export interface VariantPlayOptions {
  playedAt?: number;
  file: string;
  text: string;
  plan: string;
  taskId?: string;
}

export interface VariantKeepOptions {
  rule?: KeepRule;
  taskId?: string;
  keptResult?: boolean;
  losers?: readonly VariantPlace[];
}

export interface VariantBed {
  bed: FlowBed;
  disk: InMemoryVariantDiskAdapter;
  worktree: string;
  documents: string;
  ready: MockInstance<FlowService["variantsReady"]>;
  setAside: MockInstance<FlowService["variantSetAside"]>;
  kept: MockInstance<FlowService["variantKept"]>;
  merged: MockInstance<FlowService["lanesMerged"]>;
  startCommit: () => string | null;
  start: (taskId?: string, places?: readonly VariantPlace[]) => Promise<void>;
  play: (place: VariantPlace, writes: VariantPlayOptions) => Promise<void>;
  keep: (
    winner: VariantPlace | null,
    options?: VariantKeepOptions,
  ) => Promise<void>;
}

export function variantPlaceOf(label: string, key = "r1"): VariantPlace {
  return { key, stepId: "try", folder: "try", label, slug: label };
}

export const CAREFUL = variantPlaceOf("careful");
export const TERSE = variantPlaceOf("terse");

export function variantStepRules(rule: KeepRule = "artifacts"): VariantStep {
  return {
    keep: rule,
    state: ["state.json"],
    budget: null,
    workspace: "shared",
  };
}

export function inMemoryDiskOf(
  bed: Pick<FlowBed, "module">,
): InMemoryVariantDiskAdapter {
  const port = bed.module.get<symbol, unknown>(VARIANT_DISK_PORT, {
    strict: false,
  });
  if (!(port instanceof InMemoryVariantDiskAdapter)) {
    throw new TypeError("the bed does not run the in-memory variant disk");
  }
  return port;
}

export function realVariantDisk(
  processes: Pick<ProcessService, "run">,
): NonNullable<FlowBedOptions["overrides"]>[number] {
  return {
    provide: VARIANT_DISK_PORT,
    useValue: new NodeVariantDiskAdapter(processes),
  };
}

export async function bootVariants(): Promise<VariantBed> {
  const bed = await bootFlows();
  const disk = inMemoryDiskOf(bed);
  const flows = bed.module.get(FlowService);
  const ready = vi.spyOn(flows, "variantsReady").mockResolvedValue(true);
  const setAside = vi.spyOn(flows, "variantSetAside").mockResolvedValue();
  const kept = vi.spyOn(flows, "variantKept").mockResolvedValue();
  const merged = vi.spyOn(flows, "lanesMerged").mockResolvedValue();
  vi.spyOn(flows, "variantFolders").mockResolvedValue([]);
  await createFlowTask(bed, {
    startRef: null,
    inputs: null,
    from: "base",
    id: VARIANT_TASK_ID,
    orgId: null,
    prompt: "Fix the login",
    session: firstSessionOf(VARIANT_TASK_ID),
  });
  await seedFlowRun(bed.module, {
    runId: VARIANT_RUN_ID,
    taskId: VARIANT_TASK_ID,
  });
  const worktrees = bed.module.get(WorktreeService);
  const worktree = (
    await vi.waitUntil(async () => worktrees.placeOf(VARIANT_TASK_ID))
  ).path;
  const documents = `${worktree}/${(await worktrees.taskFolderOf(VARIANT_TASK_ID)) ?? ""}`;
  bed.git.filesOf(worktree).set("app.ts", "start\n");
  disk.put(`${documents}/plan.md`, "the plan\n");
  disk.put(`${worktree}/state.json`, "{}\n");
  const startCommit = (): string | null => {
    const outcome = ready.mock.calls.at(-1)?.[0].outcome ?? null;
    return outcome?.kind === "start" ? outcome.commit : null;
  };

  return {
    bed,
    disk,
    worktree,
    documents,
    ready,
    setAside,
    kept,
    merged,
    startCommit,
    start: async (taskId = VARIANT_TASK_ID, places = [CAREFUL, TERSE]) => {
      bed.events.publish(
        new FlowVariantsStartingEvent({
          runId: VARIANT_RUN_ID,
          taskId,
          seq: 1,
          variantStep: variantStepRules(),
          places: [...places],
        }),
      );
      await vi.waitFor(() => {
        expect(ready).toHaveBeenCalledTimes(1);
      });
    },
    play: async (
      place,
      { taskId = VARIANT_TASK_ID, playedAt = 1, ...writes },
    ) => {
      const calls = setAside.mock.calls.length;
      bed.git.filesOf(worktree).set(writes.file, writes.text);
      disk.put(`${documents}/plan.md`, writes.plan);
      disk.put(`${worktree}/state.json`, `{"by":"${place.slug}"}\n`);
      bed.events.publish(
        new FlowVariantEndedEvent({
          runId: VARIANT_RUN_ID,
          taskId,
          seq: 2,
          variantStep: variantStepRules(),
          start: startCommit(),
          place,
          playedAt,
        }),
      );
      await vi.waitFor(() => {
        expect(setAside).toHaveBeenCalledTimes(calls + 1);
      });
    },
    keep: async (
      winner,
      {
        rule = "artifacts",
        taskId = VARIANT_TASK_ID,
        keptResult = false,
        losers = [CAREFUL, TERSE].filter((place) => place !== winner),
      } = {},
    ) => {
      bed.events.publish(
        new FlowVariantKeepRequestedEvent({
          runId: VARIANT_RUN_ID,
          taskId,
          seq: 4,
          variantStep: variantStepRules(rule),
          start: startCommit(),
          winner,
          keptResult,
          losers: [...losers],
          laneSeqs: [],
        }),
      );
      await vi.waitFor(() => {
        expect(kept).toHaveBeenCalledTimes(1);
      });
    },
  };
}
