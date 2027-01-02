import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FlowLanesClosingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-closing.event";
import { FlowLanesEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-ended.event";
import { FlowVariantKeepRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-keep-requested.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type VariantsReady,
  type VariantStep,
} from "@repo/core/modules/flow/flow.service";
import { NodeVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/node-variant-disk.adapter";
import { VARIANT_DISK_PORT } from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { LaneWorkspaceService } from "@repo/core/modules/variant/services/lane-workspace/lane-workspace.service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import {
  VariantWorkFailed,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { seedFlowRun } from "@repo/core/test-utils/script-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import {
  bootVariants,
  CAREFUL,
  TERSE,
  VARIANT_RUN_ID as RUN_ID,
  VARIANT_TASK_ID as TASK_ID,
  type VariantBed,
} from "@repo/core/test-utils/variant-testing";
import { absoluteVariantDirOf } from "@repo/sdk/variant-path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REFS = `refs/verdikt/runs/${TASK_ID}/r1/try`;

const OWN: VariantStep = {
  keep: "artifacts",
  state: ["state.json"],
  budget: null,
  workspace: "own",
};

function dirIn(worktree: string, slug: string): string {
  return absoluteVariantDirOf(worktree, { key: "r1", folder: "try", slug });
}

describe("LaneWorkspaceService", () => {
  let variants: VariantBed;
  let worktrees: WorktreeService;

  beforeEach(async () => {
    variants = await bootVariants();
    worktrees = variants.bed.module.get(WorktreeService);
  });

  afterEach(async () => {
    await variants.bed.module.close();
  });

  async function started(): Promise<string> {
    variants.bed.events.publish(
      new FlowVariantsStartingEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: OWN,
        places: [CAREFUL, TERSE],
      }),
    );
    await vi.waitFor(() => {
      expect(variants.ready).toHaveBeenCalledTimes(1);
    });
    const outcome = variants.ready.mock.calls[0]?.[0].outcome;
    return outcome?.kind === "lanes" ? outcome.commit : "";
  }

  async function lanePaths(): Promise<string[]> {
    return (await worktrees.lanesOfTask(TASK_ID)).map((lane) => lane.path);
  }

  it("starts each variant of an own step in a lane worktree of its own, with the task's documents and state cloned in", async () => {
    const commit = await started();

    expect(variants.ready).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: { kind: "lanes", commit: expect.any(String), failed: [] },
    });
    expect(commit).not.toBe("");
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    expect(lanes.map(({ seq, name }) => ({ seq, name }))).toEqual([
      { seq: 2, name: "try-careful" },
      { seq: 3, name: "try-terse" },
    ]);
    for (const { path } of lanes) {
      const folder = variants.documents.slice(variants.worktree.length);
      expect(variants.disk.read(`${path}${folder}/plan.md`)).toBe("the plan\n");
      expect(variants.disk.read(`${path}/state.json`)).toBe("{}\n");
    }
  });

  it("marks a lane failed when the task's documents cannot be cloned into it, removes its worktree, and starts the others", async () => {
    vi.spyOn(variants.disk, "clone").mockResolvedValueOnce(false);
    const folder = variants.documents.slice(variants.worktree.length + 1);

    await started();

    expect(variants.ready).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: {
        kind: "lanes",
        commit: expect.any(String),
        failed: [
          {
            index: 0,
            reason: `${folder} could not be cloned into the lane's worktree.`,
          },
        ],
      },
    });
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    expect(lanes.map(({ seq }) => seq)).toEqual([3]);
    expect(variants.disk.read(`${lanes[0]?.path ?? ""}/state.json`)).toBe(
      "{}\n",
    );
  });

  async function setAside(failing = (): void => {}): Promise<string> {
    return setAsideStarted(await started(), failing);
  }

  async function setAsideStarted(
    start: string,
    failing = (): void => {},
  ): Promise<string> {
    const [careful, terse] = await lanePaths();
    variants.bed.git.filesOf(careful ?? "").set("app.ts", "careful\n");
    variants.bed.git.filesOf(terse ?? "").set("app.ts", "terse\n");
    failing();
    variants.bed.events.publish(
      new FlowLanesEndedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: OWN,
        start,
        lanes: [
          { seq: 2, place: CAREFUL, failed: false },
          { seq: 3, place: TERSE, failed: false },
        ],
      }),
    );
    await vi.waitFor(() => {
      expect(variants.setAside).toHaveBeenCalledTimes(1);
    });
    return start;
  }

  it("sets each lane's work aside under its ref, from its own worktree, and leaves the task's worktree alone", async () => {
    await setAside();

    expect(variants.setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: { kind: "set-aside" },
    });
    const refs = variants.bed.git.refsOf(variants.worktree);
    expect(refs).toEqual(
      expect.arrayContaining([`${REFS}/careful`, `${REFS}/terse`]),
    );
    expect(variants.bed.git.filesOf(variants.worktree).get("app.ts")).toBe(
      "start\n",
    );
  });

  it("tells the flow the lanes stayed out, with the reason, when setting one aside fails", async () => {
    const work = variants.bed.module.get(VariantWorkService);

    await setAside(() => {
      vi.spyOn(work, "snapshot").mockRejectedValueOnce(
        new VariantWorkFailed("The lane's work could not be saved."),
      );
    });

    expect(variants.setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: {
        kind: "failed",
        reason: "The lane's work could not be saved.",
      },
    });
  });

  it("sets aside what a failed lane left in its worktree, and passes over a failed lane that has none", async () => {
    const start = await started();
    const [careful, terse] = await worktrees.lanesOfTask(TASK_ID);
    variants.bed.git.filesOf(careful?.path ?? "").set("app.ts", "careful\n");
    await worktrees.removeLanes([terse?.laneId ?? ""]);

    variants.bed.events.publish(
      new FlowLanesEndedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: OWN,
        start,
        lanes: [
          { seq: 2, place: CAREFUL, failed: true },
          { seq: 3, place: TERSE, failed: true },
        ],
      }),
    );

    await vi.waitFor(() => {
      expect(variants.setAside).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 1,
        outcome: { kind: "set-aside" },
      });
    });
    const refs = variants.bed.git.refsOf(variants.worktree);
    expect(refs).toContain(`${REFS}/careful`);
    expect(refs).not.toContain(`${REFS}/terse`);
  });

  it("tells the flow the lanes stayed out when a lane's worktree is gone before it is set aside", async () => {
    const start = await started();
    const [careful] = await worktrees.lanesOfTask(TASK_ID);
    await worktrees.removeLanes([careful?.laneId ?? ""]);
    variants.bed.events.publish(
      new FlowLanesEndedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: OWN,
        start,
        lanes: [
          { seq: 2, place: CAREFUL, failed: false },
          { seq: 3, place: TERSE, failed: false },
        ],
      }),
    );

    await vi.waitFor(() => {
      expect(variants.setAside).toHaveBeenCalledTimes(1);
    });

    expect(variants.setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: {
        kind: "failed",
        reason: "The worktree of a lane is gone, so its work was not kept.",
      },
    });
  });

  it("tells the flow the lanes could not be set aside when an unexpected error stops it", async () => {
    await setAside(() => {
      vi.spyOn(worktrees, "laneAt").mockRejectedValueOnce(
        new Error("database gone"),
      );
    });

    expect(variants.setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: { kind: "failed", reason: "The lanes could not be set aside." },
    });
  });

  it("merges the kept lane into the task's worktree, then removes the lanes of the step", async () => {
    const start = await setAside();

    variants.bed.events.publish(
      new FlowVariantKeepRequestedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 4,
        variantStep: OWN,
        start,
        winner: CAREFUL,
        keptResult: false,
        losers: [TERSE],
        laneSeqs: [2, 3],
      }),
    );

    await vi.waitFor(() => {
      expect(variants.kept).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 4,
        outcome: { kind: "kept" },
      });
    });
    expect(variants.bed.git.filesOf(variants.worktree).get("app.ts")).toBe(
      "careful\n",
    );
    expect(await lanePaths()).toEqual([]);
  });

  it("makes each lane's variant folder, git-ignored, and copies what the lane wrote there to the task's variant folder once set aside", async () => {
    const start = await started();
    const [careful, terse] = await lanePaths();
    expect(await variants.disk.exists(dirIn(careful ?? "", "careful"))).toBe(
      true,
    );
    expect(variants.disk.read(`${terse}/.verdikt/runs/.gitignore`)).not.toBe(
      null,
    );
    await variants.disk.write({
      path: `${dirIn(careful ?? "", "careful")}/report.md`,
      bytes: new TextEncoder().encode("careful report\n"),
    });

    await setAsideStarted(start);

    expect(
      variants.disk.read(`${dirIn(variants.worktree, "careful")}/report.md`),
    ).toBe("careful report\n");
    expect(
      variants.disk.read(`${dirIn(variants.worktree, "terse")}/report.md`),
    ).toBeNull();
  });

  it("ends the sessions of the lanes of a kept step before it removes the lanes", async () => {
    const start = await setAside();
    const order: string[] = [];
    vi.spyOn(
      variants.bed.module.get(FlowService),
      "endLaneSessions",
    ).mockImplementation(({ runId, seqs }) => {
      order.push(`${runId} ${seqs.join()}`);
      return Promise.resolve();
    });
    vi.spyOn(worktrees, "removeLanesOfSteps").mockImplementation(() => {
      order.push("removed");
      return Promise.resolve();
    });

    variants.bed.events.publish(
      new FlowVariantKeepRequestedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 4,
        variantStep: OWN,
        start,
        winner: CAREFUL,
        keptResult: false,
        losers: [TERSE],
        laneSeqs: [2, 3],
      }),
    );

    await vi.waitFor(() => {
      expect(order).toEqual([`${RUN_ID} 2,3`, "removed"]);
    });
  });

  it("keeps the winner even when the lanes cannot be removed, and says so in the log", async () => {
    vi.spyOn(worktrees, "removeLanesOfSteps").mockRejectedValue(
      new Error("busy"),
    );

    variants.bed.events.publish(
      new FlowVariantKeepRequestedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 4,
        variantStep: OWN,
        start: null,
        winner: CAREFUL,
        keptResult: false,
        losers: [TERSE],
        laneSeqs: [2, 3],
      }),
    );

    await vi.waitFor(() => {
      expect(variants.kept).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 4,
        outcome: { kind: "kept" },
      });
    });
    expect(variants.bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "the lanes of a flow run stay",
        fields: expect.objectContaining({ runId: RUN_ID }),
      }),
    );
  });

  it("removes at start-up the lanes of a run that is over, and those of no other", async () => {
    await started();
    const over = vi
      .spyOn(variants.bed.module.get(FlowService), "isOver")
      .mockResolvedValue(false);
    const lanes = variants.bed.module.get(LaneWorkspaceService);
    lanes.onApplicationBootstrap();
    await vi.waitFor(() => {
      expect(over).toHaveBeenCalledTimes(2);
    });
    expect(await lanePaths()).toHaveLength(2);

    over.mockResolvedValue(true);
    lanes.onApplicationBootstrap();

    await vi.waitFor(async () => {
      expect(await lanePaths()).toEqual([]);
    });
  });

  it("removes the lanes it made for a run that stopped meanwhile, and only those", async () => {
    await seedFlowRun(variants.bed.module, {
      runId: "another-run",
      taskId: TASK_ID,
    });
    await worktrees.addLanes([
      {
        state: [],
        parentSeq: 0,
        taskId: TASK_ID,
        runId: "another-run",
        seq: 2,
        name: "try-other",
        commit: variants.bed.git.headOf(variants.worktree) ?? "",
      },
    ]);
    variants.ready.mockResolvedValue(false);

    await started();

    await vi.waitFor(async () => {
      expect(
        (await worktrees.lanesOfTask(TASK_ID)).map(({ runId }) => runId),
      ).toEqual(["another-run"]);
    });
  });

  it("removes the lanes it made when the start fails after them", async () => {
    vi.spyOn(
      variants.bed.module.get(VariantArtifactsService),
      "foldersMade",
    ).mockRejectedValueOnce(new Error("disk full"));

    await started();

    await vi.waitFor(async () => {
      expect(await lanePaths()).toEqual([]);
    });
  });

  it("makes the lanes of a restarted run once those of its stopped start are gone, and keeps them", async () => {
    variants.ready.mockResolvedValueOnce(false);
    for (const seq of [1, 2]) {
      variants.bed.events.publish(
        new FlowVariantsStartingEvent({
          runId: RUN_ID,
          taskId: TASK_ID,
          seq,
          variantStep: OWN,
          places: [CAREFUL, TERSE],
        }),
      );
    }

    await vi.waitFor(() => {
      expect(variants.ready).toHaveBeenCalledTimes(2);
    });

    expect(variants.ready).toHaveBeenLastCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: { kind: "lanes", commit: expect.any(String), failed: [] },
    });
    expect(
      (await worktrees.lanesOfTask(TASK_ID)).map(({ seq }) => seq),
    ).toEqual([3, 4]);
  });

  it("removes the lanes a run that is over closes, and leaves those a restart of that run made since", async () => {
    await started();
    const [since] = await worktrees.addLanes([
      {
        state: [],
        parentSeq: 0,
        taskId: TASK_ID,
        runId: RUN_ID,
        seq: 7,
        name: "try.2-careful",
        commit: "HEAD",
      },
    ]);

    variants.bed.events.publish(
      new FlowLanesClosingEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seqs: [2, 3],
      }),
    );

    await vi.waitFor(async () => {
      expect(await lanePaths()).toEqual([since?.place.path]);
    });
  });
});

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trim();
}

describe("LaneWorkspaceService, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let root: string;
  let taskPath: string;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-own-lanes-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    await writeFile(join(root, "app.ts"), "start\n");
    git(root, "add", "app.ts");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreVariantModule],
      overrides: [
        ...realGitAndDisk({
          processes: processes.service,
          path: SETUP_ENV.PATH,
          keptDocuments: join(top, "archived-documents"),
          env: SETUP_ENV,
        }),
        {
          provide: VARIANT_DISK_PORT,
          useValue: new NodeVariantDiskAdapter(processes.service),
        },
      ],
    });
    const repoId = await bed.seedRepo(root);
    const view = await bed.module.get(WorktreeService).create(
      {
        taskId: TASK_ID,
        repoId,
        repoRoot: root,
        repoName: "platform",
        title: "Try two ways",
        prompt: "Try two ways",
      },
      () => Promise.resolve(),
    );
    taskPath = view.path ?? "";
    await seedFlowRun(bed.module, { runId: RUN_ID, taskId: TASK_ID });
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("keeps the winning lane's code in the task's worktree and leaves no lane worktree behind", async () => {
    const flows = bed.module.get(FlowService);
    const ready = vi.spyOn(flows, "variantsReady").mockResolvedValue(true);
    const setAside = vi.spyOn(flows, "variantSetAside").mockResolvedValue();
    const kept = vi.spyOn(flows, "variantKept").mockResolvedValue();
    const worktrees = bed.module.get(WorktreeService);
    const step: VariantStep = { ...OWN, state: [] };
    await writeFile(join(taskPath, "app.ts"), "uncommitted\n");

    bed.events.publish(
      new FlowVariantsStartingEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: step,
        places: [CAREFUL, TERSE],
      }),
    );
    await vi.waitFor(() => {
      expect(ready).toHaveBeenCalledTimes(1);
    });
    const outcome: VariantsReady | undefined = ready.mock.calls[0]?.[0].outcome;
    expect(outcome).toEqual({
      kind: "lanes",
      commit: expect.any(String),
      failed: [],
    });
    const start = outcome?.kind === "lanes" ? outcome.commit : "";
    const [careful, terse] = await worktrees.lanesOfTask(TASK_ID);
    expect(await readFile(join(careful?.path ?? "", "app.ts"), "utf8")).toBe(
      "uncommitted\n",
    );
    await writeFile(join(careful?.path ?? "", "app.ts"), "careful\n");
    await writeFile(join(terse?.path ?? "", "app.ts"), "terse\n");

    bed.events.publish(
      new FlowLanesEndedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: step,
        start,
        lanes: [
          { seq: 2, place: CAREFUL, failed: false },
          { seq: 3, place: TERSE, failed: false },
        ],
      }),
    );
    await vi.waitFor(() => {
      expect(setAside).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 1,
        outcome: { kind: "set-aside" },
      });
    });
    bed.events.publish(
      new FlowVariantKeepRequestedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 4,
        variantStep: step,
        start,
        winner: CAREFUL,
        keptResult: false,
        losers: [TERSE],
        laneSeqs: [2, 3],
      }),
    );
    await vi.waitFor(() => {
      expect(kept).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 4,
        outcome: { kind: "kept" },
      });
    });

    expect(await readFile(join(taskPath, "app.ts"), "utf8")).toBe("careful\n");
    expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    const listed = git(root, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((line) => line.startsWith("worktree "));
    expect(listed).toEqual([`worktree ${root}`, `worktree ${taskPath}`]);
  });

  async function laneRemade(commit: string | null) {
    const flows = bed.module.get(FlowService);
    const ready = vi.spyOn(flows, "variantsReady").mockResolvedValue(true);
    const makes = vi.spyOn(flows, "makesLanesWith");
    bed.module.get(LaneWorkspaceService).onModuleInit();
    const make = makes.mock.calls[0]?.[0];
    await writeFile(join(taskPath, "app.ts"), "uncommitted\n");
    await writeFile(join(taskPath, "state.json"), "{}\n");
    const props = {
      runId: RUN_ID,
      taskId: TASK_ID,
      seq: 1,
      variantStep: OWN,
      places: [CAREFUL, TERSE],
    };
    bed.events.publish(new FlowVariantsStartingEvent(props));
    await vi.waitFor(() => {
      expect(ready).toHaveBeenCalledTimes(1);
    });
    const outcome = ready.mock.calls[0]?.[0].outcome;
    const start = outcome?.kind === "lanes" ? outcome.commit : "";
    const worktrees = bed.module.get(WorktreeService);
    const [careful, terse] = await worktrees.lanesOfTask(TASK_ID);
    await worktrees.removeLanes([careful?.laneId ?? ""]);
    await writeFile(join(terse?.path ?? "", "app.ts"), "terse\n");
    await writeFile(join(taskPath, "app.ts"), "edited since\n");
    const failed = await make?.({
      ...props,
      start: commit ?? start,
      lanes: [{ index: 0, place: CAREFUL }],
    });
    return { failed, careful: careful?.path ?? "", terse: terse?.path ?? "" };
  }

  it("makes the worktree of one lane again as its step started it, and leaves the other lane as it is", async () => {
    const { failed, careful, terse } = await laneRemade(null);

    expect(failed).toEqual([]);
    expect(await readFile(join(careful, "app.ts"), "utf8")).toBe(
      "uncommitted\n",
    );
    expect(await readFile(join(careful, "state.json"), "utf8")).toBe("{}\n");
    expect(
      await readFile(join(careful, ".verdikt/runs/.gitignore"), "utf8"),
    ).toBe("*\n");
    expect(await readFile(join(terse, "app.ts"), "utf8")).toBe("terse\n");
  });

  it("names the start commit when it is gone, and leaves nothing of the lane", async () => {
    const gone = "0".repeat(39) + "1";

    const { failed, careful, terse } = await laneRemade(gone);

    expect(failed).toEqual([
      { index: 0, reason: `Git could not add the lane worktree at ${gone}.` },
    ]);
    const worktrees = bed.module.get(WorktreeService);
    expect(
      (await worktrees.lanesOfTask(TASK_ID)).map(({ path }) => path),
    ).toEqual([terse]);
    expect(git(root, "worktree", "list")).not.toContain(careful);
  });
});
