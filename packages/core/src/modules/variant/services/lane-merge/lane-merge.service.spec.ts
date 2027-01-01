import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FlowLanesEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-ended.event";
import { FlowMergeCheckEvent } from "@repo/core/modules/flow/domain/flow-run/flow-merge-check.event";
import {
  FlowMergeRequestedEvent,
  type MergeReport,
} from "@repo/core/modules/flow/domain/flow-run/flow-merge-requested.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type VariantPlace,
  type VariantStep,
  type VersionWritten,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { NodeVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/node-variant-disk.adapter";
import { VARIANT_DISK_PORT } from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { LeftConflictService } from "@repo/core/modules/variant/services/left-conflict/left-conflict.service";
import { MergeChoiceService } from "@repo/core/modules/variant/services/merge-choice/merge-choice.service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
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
  variantPlaceOf,
} from "@repo/core/test-utils/variant-testing";
import { variantDocumentsOf } from "@repo/sdk/variant-path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BRIEF = variantPlaceOf("brief");

const PLACES = [CAREFUL, TERSE, BRIEF];

const OWN: VariantStep = {
  keep: "artifacts",
  state: ["state.json"],
  budget: null,
  workspace: "own",
};

const LANE_SEQS = [2, 3, 4];

const GIT_FAILED: MergeReport = { checked: [], commit: null, failure: "git" };

interface LaneWrites {
  files?: Record<string, string>;
  documents?: Record<string, string>;
  state?: string;
}

function lanesOf(report: MergeReport | undefined): string[] {
  return (report?.checked ?? []).map(
    ({ lane, outcome }) => `${lane}:${outcome}`,
  );
}

function mergeRefsOf(variants: VariantBed): string[] {
  return variants.bed.git
    .refsOf(variants.worktree)
    .filter((ref) => ref.includes(".merge-5"));
}

function mergeRequest(
  start: string,
  attempt: string | null = null,
): FlowMergeRequestedEvent {
  return new FlowMergeRequestedEvent({
    runId: RUN_ID,
    taskId: TASK_ID,
    seq: 5,
    variantStep: OWN,
    start,
    lanes: PLACES.map((place) => ({ place, merges: true })),
    laneSeqs: LANE_SEQS,
    attempt,
  });
}

describe("LaneMergeService", () => {
  let variants: VariantBed;
  let worktrees: WorktreeService;

  beforeEach(async () => {
    variants = await bootVariants();
    worktrees = variants.bed.module.get(WorktreeService);
  });

  afterEach(async () => {
    await variants.bed.module.close();
  });

  async function lanesEnded(writes: LaneWrites[]): Promise<string> {
    variants.bed.events.publish(
      new FlowVariantsStartingEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: OWN,
        places: PLACES,
      }),
    );
    await vi.waitFor(() => {
      expect(variants.ready).toHaveBeenCalledTimes(1);
    });
    const outcome = variants.ready.mock.calls[0]?.[0].outcome;
    const start = outcome?.kind === "lanes" ? outcome.commit : "";
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    const folder = variants.documents.slice(variants.worktree.length);
    for (const [index, lane] of lanes.entries()) {
      const write = writes[index] ?? {};
      for (const [path, text] of Object.entries(write.files ?? {})) {
        variants.bed.git.filesOf(lane.path).set(path, text);
      }
      for (const [name, text] of Object.entries(write.documents ?? {})) {
        variants.disk.put(`${lane.path}${folder}/${name}`, text);
      }
      if (write.state !== undefined) {
        variants.disk.put(`${lane.path}/state.json`, write.state);
      }
    }
    variants.bed.events.publish(
      new FlowLanesEndedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: OWN,
        start,
        lanes: lanes.map((lane, index) => ({
          seq: lane.seq,
          place: PLACES[index] ?? CAREFUL,
          failed: false,
        })),
      }),
    );
    await vi.waitFor(() => {
      expect(variants.setAside).toHaveBeenCalledTimes(1);
    });
    return start;
  }

  async function merged(
    start: string,
    lanes: { place: VariantPlace; merges: boolean }[] = PLACES.map((place) => ({
      place,
      merges: true,
    })),
  ) {
    variants.bed.events.publish(
      new FlowMergeRequestedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 5,
        variantStep: OWN,
        start,
        lanes,
        laneSeqs: LANE_SEQS,
        attempt: null,
      }),
    );
    await vi.waitFor(() => {
      expect(variants.merged).toHaveBeenCalledTimes(1);
    });
    return variants.merged.mock.calls[0]?.[0];
  }

  function taskFiles(): Map<string, string> {
    return variants.bed.git.filesOf(variants.worktree);
  }

  it("merges every lane into the task's worktree in the file's order, without moving its HEAD, then removes the lane worktrees", async () => {
    const start = await lanesEnded([
      { files: { "api.ts": "api\n" } },
      { files: { "web.ts": "web\n" } },
      { files: { "docs.md": "docs\n" } },
    ]);
    const head = variants.bed.git.headOf(variants.worktree);

    const answer = await merged(start);

    expect(answer).toStrictEqual({
      runId: RUN_ID,
      seq: 5,
      outcome: {
        checked: [
          { lane: "careful", outcome: "merged", conflict: null },
          { lane: "terse", outcome: "merged", conflict: null },
          { lane: "brief", outcome: "merged", conflict: null },
        ],
        commit: expect.any(String),
        failure: null,
      },
    });
    expect(
      [...taskFiles()].toSorted(([one], [other]) => one.localeCompare(other)),
    ).toEqual([
      ["api.ts", "api\n"],
      ["app.ts", "start\n"],
      ["docs.md", "docs\n"],
      ["web.ts", "web\n"],
    ]);
    expect(variants.bed.git.headOf(variants.worktree)).toBe(head);
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
  });

  async function checked(
    report: MergeReport,
    {
      leaves = false,
      calls = 2,
      attempt = null,
    }: { leaves?: boolean; calls?: number; attempt?: string | null } = {},
  ) {
    const lane = report.checked.find((one) => one.outcome === "conflict");
    variants.bed.events.publish(
      new FlowMergeCheckEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 5,
        variantStep: OWN,
        start: STARTED.start,
        lanes: PLACES.map((place) => ({ place, merges: true })),
        laneSeqs: LANE_SEQS,
        report,
        lane: lane?.lane ?? "",
        leaves,
        attempt,
      }),
    );
    await vi.waitFor(() => {
      expect(variants.merged).toHaveBeenCalledTimes(calls);
    });
    return variants.merged.mock.calls[calls - 1]?.[0].outcome;
  }

  const STARTED = { start: "" };

  async function conflicted(): Promise<MergeReport | undefined> {
    STARTED.start = await lanesEnded([
      { files: { "app.ts": "careful\n" } },
      { files: { "web.ts": "web\n" } },
      { files: { "app.ts": "brief\n" } },
    ]);
    return (await merged(STARTED.start))?.outcome;
  }

  it("writes the conflict of a lane with the lanes merged before it into the task, markers and all, and keeps the lanes", async () => {
    const outcome = await conflicted();

    expect(outcome).toStrictEqual({
      checked: [
        { lane: "careful", outcome: "merged", conflict: null },
        { lane: "terse", outcome: "merged", conflict: null },
        {
          lane: "brief",
          outcome: "conflict",
          paths: ["app.ts"],
          hunks: 1,
          marked: ["app.ts"],
          unmarked: [],
          before: expect.any(String),
        },
      ],
      commit: null,
      failure: null,
    });
    expect(taskFiles().get("app.ts")).toContain("<<<<<<<");
    expect(taskFiles().get("web.ts")).toBe("web\n");
    expect(await worktrees.lanesOfTask(TASK_ID)).toHaveLength(3);
  });

  it("merges the lane the agent resolved once no marker is left, then removes the lanes", async () => {
    const report = await conflicted();
    taskFiles().set("app.ts", "careful\nbrief\n");

    const outcome = await checked(report ?? GIT_FAILED);

    expect(outcome).toStrictEqual({
      checked: [
        { lane: "careful", outcome: "merged", conflict: null },
        { lane: "terse", outcome: "merged", conflict: null },
        {
          lane: "brief",
          outcome: "merged",
          conflict: {
            paths: ["app.ts"],
            hunks: 1,
            marked: ["app.ts"],
            unmarked: [],
          },
        },
      ],
      commit: expect.any(String),
      failure: null,
    });
    expect(taskFiles().get("app.ts")).toBe("careful\nbrief\n");
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
  });

  it("answers the same conflict, its hunks counted again, while markers remain", async () => {
    const report = await conflicted();

    const outcome = await checked(report ?? GIT_FAILED);

    expect(outcome).toStrictEqual(report);
    expect(taskFiles().get("app.ts")).toContain("<<<<<<<");
    expect(await worktrees.lanesOfTask(TASK_ID)).toHaveLength(3);
  });

  it("leaves a lane out by giving the task back the files it had before that lane, then merges the rest", async () => {
    const report = await conflicted();

    const outcome = await checked(report ?? GIT_FAILED, { leaves: true });

    expect(outcome).toMatchObject({
      checked: [
        { lane: "careful", outcome: "merged" },
        { lane: "terse", outcome: "merged" },
        {
          lane: "brief",
          outcome: "left-out",
          conflict: { paths: ["app.ts"], hunks: 1 },
        },
      ],
      failure: null,
    });
    expect(taskFiles().get("app.ts")).toBe("careful\n");
    expect(taskFiles().get("web.ts")).toBe("web\n");
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
  });

  it("keeps the commits it started from while a conflict waits, and drops them once the merge is done", async () => {
    const report = await conflicted();
    expect(mergeRefsOf(variants)).toHaveLength(1);

    await checked(report ?? GIT_FAILED, { leaves: true });

    await vi.waitFor(() => {
      expect(mergeRefsOf(variants)).toEqual([]);
    });
  });

  it("leaves out a lane that did not succeed, and merges nothing when no lane did", async () => {
    const start = await lanesEnded([
      { files: { "api.ts": "api\n" } },
      { files: { "web.ts": "web\n" } },
      { files: { "docs.md": "docs\n" } },
    ]);

    const answer = await merged(start, [
      { place: CAREFUL, merges: false },
      { place: TERSE, merges: true },
      { place: BRIEF, merges: false },
    ]);

    expect(answer?.outcome.checked).toStrictEqual([
      { lane: "careful", outcome: "left-out", conflict: null },
      { lane: "terse", outcome: "merged", conflict: null },
      { lane: "brief", outcome: "left-out", conflict: null },
    ]);
    expect(taskFiles().has("web.ts")).toBe(true);
    expect(taskFiles().has("api.ts")).toBe(false);
  });

  it("writes nothing and reports success when every lane is left out", async () => {
    const start = await lanesEnded([{}, {}, {}]);

    const answer = await merged(
      start,
      PLACES.map((place) => ({ place, merges: false })),
    );

    expect(answer?.outcome).toStrictEqual({
      checked: [
        { lane: "careful", outcome: "left-out", conflict: null },
        { lane: "terse", outcome: "left-out", conflict: null },
        { lane: "brief", outcome: "left-out", conflict: null },
      ],
      commit: null,
      failure: null,
    });
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
  });

  it("brings the documents back in the file's order, a later lane's change of the same document under variants/<slug>/, and leaves the state: files alone", async () => {
    const start = await lanesEnded([
      { documents: { "plan.md": "careful plan\n" }, state: '{"by":"c"}\n' },
      { documents: { "plan.md": "terse plan\n", "notes.md": "notes\n" } },
      { documents: { "plan.md": "the plan\n" } },
    ]);

    await merged(start);

    const { documents } = variants;
    expect(variants.disk.read(`${documents}/plan.md`)).toBe("careful plan\n");
    expect(variants.disk.read(`${documents}/notes.md`)).toBe("notes\n");
    expect(
      variants.disk.read(
        `${documents}/${variantDocumentsOf({ key: "r1", slug: "terse" })}/plan.md`,
      ),
    ).toBe("terse plan\n");
    expect(
      variants.disk.read(
        `${documents}/${variantDocumentsOf({ key: "r1", slug: "brief" })}/plan.md`,
      ),
    ).toBeNull();
    expect(variants.disk.read(`${variants.worktree}/state.json`)).toBe("{}\n");
  });

  it("answers a merge request replayed after a restart as it answered it first, from the files the task had before the merge", async () => {
    const first = await conflicted();
    const written = taskFiles().get("app.ts");

    variants.bed.events.publish(mergeRequest(STARTED.start));
    await vi.waitFor(() => {
      expect(variants.merged).toHaveBeenCalledTimes(2);
    });

    const again = variants.merged.mock.calls[1]?.[0].outcome;
    expect(lanesOf(again)).toEqual(lanesOf(first));
    expect(taskFiles().get("app.ts")).toBe(written);
  });

  function documentFailsOnce(): void {
    vi.spyOn(variants.disk, "copyFile").mockResolvedValueOnce(false);
  }

  it("keeps what the user wrote since a merge that failed on its documents, when it is retried", async () => {
    const start = await lanesEnded([
      { files: { "api.ts": "api\n" }, documents: { "plan.md": "plan\n" } },
      { files: { "web.ts": "web\n" } },
    ]);
    documentFailsOnce();
    expect((await merged(start))?.outcome.failure).toBe("documents");
    taskFiles().set("mine.ts", "mine\n");
    taskFiles().set("web.ts", "web, by hand\n");

    variants.bed.events.publish(mergeRequest(start, "1-0"));
    await vi.waitFor(() => {
      expect(variants.merged).toHaveBeenCalledTimes(2);
    });

    expect(taskFiles().get("mine.ts")).toBe("mine\n");
    expect(taskFiles().get("api.ts")).toBe("api\n");
    expect(taskFiles().get("web.ts")).toContain("web, by hand\n");
  });

  it("keeps what the user wrote since a check that failed, when it is retried", async () => {
    const report = (await conflicted()) ?? GIT_FAILED;
    taskFiles().set("app.ts", "careful\nbrief\n");
    vi.spyOn(
      variants.bed.module.get(GitService),
      "setRef",
    ).mockImplementationOnce(async (input) => {
      await variants.bed.git.setRef({ ...input, git: "git" });
      return false;
    });
    expect((await checked(report))?.failure).toBe("git");
    taskFiles().set("app.ts", "both, by hand\n");

    const again = await checked(report, { calls: 3, attempt: "1-0" });

    expect(again?.failure).toBeNull();
    expect(taskFiles().get("app.ts")).toBe("both, by hand\n");
    const kept = await variants.bed.module.get(GitService).treeFile({
      root: variants.worktree,
      commit: again?.commit ?? "",
      path: "app.ts",
      maxBytes: 1024,
    });
    expect(new TextDecoder().decode(kept?.bytes ?? new Uint8Array())).toBe(
      "both, by hand\n",
    );
    await vi.waitFor(() => {
      expect(mergeRefsOf(variants)).toEqual([]);
    });
  });

  it("puts the files back once when a lane left out is retried, keeping what the user wrote since", async () => {
    const report = (await conflicted()) ?? GIT_FAILED;
    vi.spyOn(
      variants.bed.module.get(VariantArtifactsService),
      "changedDocumentsOf",
    ).mockRejectedValueOnce(new Error("no folder"));
    expect((await checked(report, { leaves: true }))?.failure).toBe("git");
    expect(taskFiles().get("app.ts")).toBe("careful\n");
    taskFiles().set("app.ts", "careful, by hand\n");

    const again = await checked(report, {
      leaves: true,
      calls: 3,
      attempt: "1-0",
    });

    expect(lanesOf(again)).toEqual([
      "careful:merged",
      "terse:merged",
      "brief:left-out",
    ]);
    expect(taskFiles().get("app.ts")).toBe("careful, by hand\n");
    await vi.waitFor(() => {
      expect(mergeRefsOf(variants)).toEqual([]);
    });
  });

  it("puts the files back on Retry when the first Leave out could not", async () => {
    const report = (await conflicted()) ?? GIT_FAILED;
    vi.spyOn(
      variants.bed.module.get(GitService),
      "writeTree",
    ).mockResolvedValueOnce(false);
    expect((await checked(report, { leaves: true }))?.failure).toBe("git");
    expect(taskFiles().get("app.ts")).toContain("<<<<<<<");

    await checked(report, { leaves: true, calls: 3, attempt: "1-0" });

    expect(taskFiles().get("app.ts")).toBe("careful\n");
  });

  it("merges a request published twice at once a single time", async () => {
    STARTED.start = await lanesEnded([
      { files: { "app.ts": "careful\n" } },
      { files: { "web.ts": "web\n" } },
      { files: { "app.ts": "brief\n" } },
    ]);

    variants.bed.events.publish(mergeRequest(STARTED.start));
    variants.bed.events.publish(mergeRequest(STARTED.start));
    await vi.waitFor(() => {
      expect(variants.merged).toHaveBeenCalledTimes(2);
    });

    const [one, other] = variants.merged.mock.calls.map(
      ([answer]) => answer.outcome,
    );
    expect(lanesOf(other)).toEqual(lanesOf(one));
    expect(lanesOf(one)).toEqual([
      "careful:merged",
      "terse:merged",
      "brief:conflict",
    ]);
  });

  it("removes only the lanes of the step it joins, and keeps the lanes of an own step no join reached yet", async () => {
    const start = await lanesEnded([{ files: { "api.ts": "api\n" } }]);
    const [outer] = await worktrees.addLanes([
      {
        state: [],
        parentSeq: 0,
        taskId: TASK_ID,
        runId: RUN_ID,
        seq: 0,
        name: "outer",
        commit: start,
      },
    ]);

    await merged(start);

    await vi.waitFor(async () => {
      expect(
        (await worktrees.lanesOfTask(TASK_ID)).map((lane) => lane.name),
      ).toEqual(["outer"]);
    });
    expect(outer?.failure).toBeNull();
  });

  it("reports the merge it wrote even when the lane worktrees cannot be removed after it", async () => {
    const start = await lanesEnded([{ files: { "api.ts": "api\n" } }]);
    const gone = new Error("the lanes table is locked");
    vi.spyOn(worktrees, "removeLanes").mockRejectedValue(gone);
    vi.spyOn(worktrees, "removeLanesOfSteps").mockRejectedValue(gone);

    const answer = await merged(start, [{ place: CAREFUL, merges: true }]);

    expect(answer?.outcome).toStrictEqual({
      checked: [{ lane: "careful", outcome: "merged", conflict: null }],
      commit: expect.any(String),
      failure: null,
    });
    expect(taskFiles().get("api.ts")).toBe("api\n");
  });

  it("reports a documents failure, not a git one, when the merge wrote the files but a document could not be brought back", async () => {
    const start = await lanesEnded([
      { files: { "api.ts": "api\n" }, documents: { "plan.md": "plan\n" } },
    ]);
    vi.spyOn(variants.disk, "copyFile").mockResolvedValue(false);

    const answer = await merged(start, [{ place: CAREFUL, merges: true }]);

    expect(answer?.outcome).toStrictEqual({
      checked: [{ lane: "careful", outcome: "merged", conflict: null }],
      commit: expect.any(String),
      failure: "documents",
    });
    expect(taskFiles().get("api.ts")).toBe("api\n");
    expect(variants.bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "a document of a merged lane stayed in its lane",
        fields: expect.objectContaining({ runId: RUN_ID, lane: "careful" }),
      }),
    );
  });

  it("still brings back the other documents when one cannot be copied, and reports the documents failure", async () => {
    const start = await lanesEnded([
      { documents: { "plan.md": "plan\n" } },
      { documents: { "notes.md": "notes\n" } },
    ]);
    vi.spyOn(variants.disk, "copyFile").mockResolvedValueOnce(false);

    const answer = await merged(start);

    expect(answer?.outcome.failure).toBe("documents");
    const { documents } = variants;
    expect(variants.disk.read(`${documents}/plan.md`)).not.toBe("plan\n");
    expect(variants.disk.read(`${documents}/notes.md`)).toBe("notes\n");
  });

  it("reports a git failure, and writes nothing", async () => {
    const start = await lanesEnded([{ files: { "api.ts": "api\n" } }]);
    vi.spyOn(
      variants.bed.module.get(GitService),
      "mergeTrees",
    ).mockResolvedValueOnce({ kind: "failed" });

    const answer = await merged(start);

    expect(answer?.outcome).toStrictEqual({
      checked: [],
      commit: null,
      failure: "git",
    });
    expect(taskFiles().has("api.ts")).toBe(false);
  });

  it("writes no conflict it could not read, so a git failure on a first merge leaves no marker", async () => {
    const start = await lanesEnded([
      { files: { "app.ts": "careful\n" } },
      { files: { "web.ts": "web\n" } },
      { files: { "app.ts": "brief\n" } },
    ]);
    vi.spyOn(
      variants.bed.module.get(GitService),
      "treeFile",
    ).mockRejectedValueOnce(new Error("git went away"));

    const answer = await merged(start);

    expect(answer?.outcome).toStrictEqual(GIT_FAILED);
    expect(taskFiles().get("app.ts") ?? "").not.toContain("<<<<<<<");
  });

  it("names the lane in conflict when git failed while it wrote it, since its markers may be in the files", async () => {
    vi.spyOn(
      variants.bed.module.get(GitService),
      "writeTree",
    ).mockResolvedValueOnce(false);

    const outcome = await conflicted();

    expect(outcome).toMatchObject({
      checked: [
        { lane: "careful", outcome: "merged" },
        { lane: "terse", outcome: "merged" },
        { lane: "brief", outcome: "conflict" },
      ],
      commit: null,
      failure: "git",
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
    const why = result.error?.message ?? String(result.stderr);
    throw new Error(
      `git ${args.join(" ")} failed (status ${result.status}, signal ${result.signal}): ${why}`,
    );
  }
  return String(result.stdout).trim();
}

describe("LaneMergeService, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let root: string;
  let taskPath: string;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-merge-")));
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
        title: "Build it in parts",
        prompt: "Build it in parts",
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

  async function lanesSetAside(
    writes: Record<string, string | Uint8Array | null>[],
    inLanes: (paths: string[]) => Promise<void> = () => Promise.resolve(),
  ) {
    const flows = bed.module.get(FlowService);
    const ready = vi.spyOn(flows, "variantsReady").mockResolvedValue(true);
    const setAside = vi.spyOn(flows, "variantSetAside").mockResolvedValue();
    const merged = vi.spyOn(flows, "lanesMerged").mockResolvedValue();
    const worktrees = bed.module.get(WorktreeService);
    const step: VariantStep = { ...OWN, state: [] };
    const places = [CAREFUL, TERSE];
    bed.events.publish(
      new FlowVariantsStartingEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 1,
        variantStep: step,
        places,
      }),
    );
    await vi.waitFor(() => {
      expect(ready).toHaveBeenCalledTimes(1);
    });
    const outcome = ready.mock.calls[0]?.[0].outcome;
    const start = outcome?.kind === "lanes" ? outcome.commit : "";
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    expect(outcome).toMatchObject({ kind: "lanes" });
    expect(lanes).toHaveLength(places.length);
    for (const [index, files] of writes.entries()) {
      for (const [path, text] of Object.entries(files)) {
        const file = join(lanes[index]?.path ?? "", path);
        await (text === null ? rm(file) : writeFile(file, text));
      }
    }
    await inLanes(lanes.map((lane) => lane.path));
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
      expect(setAside).toHaveBeenCalledTimes(1);
    });
    const request = {
      runId: RUN_ID,
      taskId: TASK_ID,
      seq: 4,
      variantStep: step,
      start,
      lanes: places.map((place) => ({ place, merges: true })),
      laneSeqs: [2, 3],
      attempt: null,
    };
    return { merged, worktrees, request };
  }

  it("writes a conflict between two parts into the task's files with its markers, and gives the files back as the first part left them once the second is left out", async () => {
    const { merged, worktrees, request } = await lanesSetAside([
      { "app.ts": "careful\n" },
      { "app.ts": "terse\n" },
    ]);
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });
    const report = merged.mock.calls[0]?.[0].outcome;

    expect(report).toMatchObject({
      checked: [
        { lane: "careful", outcome: "merged" },
        { lane: "terse", outcome: "conflict", paths: ["app.ts"], hunks: 1 },
      ],
      failure: null,
    });
    expect(await readFile(join(taskPath, "app.ts"), "utf8")).toContain(
      "<<<<<<<",
    );

    bed.events.publish(
      new FlowMergeCheckEvent({
        ...request,
        report: report ?? { checked: [], commit: null, failure: "git" },
        lane: "terse",
        leaves: true,
      }),
    );
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(2);
    });

    expect(merged.mock.calls[1]?.[0].outcome).toMatchObject({
      checked: [
        { lane: "careful", outcome: "merged" },
        { lane: "terse", outcome: "left-out" },
      ],
      failure: null,
    });
    expect(await readFile(join(taskPath, "app.ts"), "utf8")).toBe("careful\n");
    expect(git(taskPath, "status", "--porcelain")).toBe("M app.ts");
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
  });

  it("puts back what a conflict wrote as it was before the merge, and nothing else, keeping the version it replaces in git", async () => {
    await writeFile(join(taskPath, "app.ts"), "uncommitted\n");
    await writeFile(join(taskPath, "notes.md"), "notes\n");
    const { merged, request } = await lanesSetAside([
      { "app.ts": "careful\n", "new.ts": "new\n" },
      { "app.ts": "terse\n" },
    ]);
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });
    const flows = bed.module.get(FlowService);
    vi.spyOn(flows, "leftConflicts").mockResolvedValue([
      {
        runId: RUN_ID,
        latest: true,
        seq: 4,
        paths: ["app.ts"],
        unmarked: [],
        lanes: ["careful", "terse"],
        place: CAREFUL,
        playedSince: false,
      },
    ]);
    vi.spyOn(flows, "whileNothingPlays").mockImplementation((_, work) =>
      work(),
    );
    const conflicts = bed.module.get(LeftConflictService);
    await expect(conflicts.of(TASK_ID)).resolves.toStrictEqual({
      files: ["app.ts"],
      restorable: true,
    });
    const mine = `${await readFile(join(taskPath, "app.ts"), "utf8")}mine\n`;
    await writeFile(join(taskPath, "app.ts"), mine);
    await writeFile(join(taskPath, "notes.md"), "mine\n");
    await writeFile(join(taskPath, "staged.md"), "staged\n");
    git(taskPath, "add", "staged.md");
    const index = git(taskPath, "ls-files", "--stage");

    const answer = await conflicts.putBack(TASK_ID);

    expect(answer).toMatchObject({
      outcome: "put-back",
      kept: { paths: ["app.ts", "new.ts"] },
    });
    expect(await readFile(join(taskPath, "app.ts"), "utf8")).toBe(
      "uncommitted\n",
    );
    await expect(readFile(join(taskPath, "new.ts"))).rejects.toThrow("ENOENT");
    expect(await readFile(join(taskPath, "notes.md"), "utf8")).toBe("mine\n");
    expect(git(taskPath, "ls-files", "--stage")).toBe(index);
    const commit = answer.kept?.commit ?? "";
    expect(`${git(taskPath, "show", `${commit}:app.ts`)}\n`).toBe(mine);
    expect(git(root, "for-each-ref", "refs/verdikt/replaced")).toContain(
      commit,
    );
    expect(
      git(root, "for-each-ref", "refs/verdikt/runs").includes("start.wrote-4"),
    ).toBe(false);
    await expect(conflicts.of(TASK_ID)).resolves.toBeNull();
  });

  it("merges a conflict the agent resolved in the task's files", async () => {
    const { merged, request } = await lanesSetAside([
      { "app.ts": "careful\n" },
      { "app.ts": "terse\n" },
    ]);
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });
    await writeFile(join(taskPath, "app.ts"), "careful\nterse\n");

    bed.events.publish(
      new FlowMergeCheckEvent({
        ...request,
        report: merged.mock.calls[0]?.[0].outcome ?? {
          checked: [],
          commit: null,
          failure: "git",
        },
        lane: "terse",
        leaves: false,
      }),
    );
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(2);
    });

    expect(merged.mock.calls[1]?.[0].outcome).toMatchObject({
      checked: [
        { lane: "careful", outcome: "merged" },
        {
          lane: "terse",
          outcome: "merged",
          conflict: { paths: ["app.ts"], hunks: 1 },
        },
      ],
      failure: null,
    });
    expect(await readFile(join(taskPath, "app.ts"), "utf8")).toBe(
      "careful\nterse\n",
    );
  });

  async function mergedThenChecked(
    writes: Record<string, string | Uint8Array | null>[],
    meanwhile: () => Promise<void> = () => Promise.resolve(),
  ) {
    const { merged, request, worktrees } = await lanesSetAside(writes);
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });
    const first = merged.mock.calls[0]?.[0].outcome ?? GIT_FAILED;
    await meanwhile();
    bed.events.publish(
      new FlowMergeCheckEvent({
        ...request,
        report: first,
        lane: "terse",
        leaves: false,
      }),
    );
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(2);
    });
    return {
      first,
      after: merged.mock.calls[1]?.[0].outcome ?? GIT_FAILED,
      worktrees,
    };
  }

  const LOGO = Uint8Array.of(0, 1, 2, 255);
  const CAREFUL_LOGO = Uint8Array.of(0, 9, 9, 255);
  const TERSE_LOGO = Uint8Array.of(0, 7, 7, 255);

  it.each([
    {
      name: "the first part deletes a file the second changes",
      writes: [{ "app.ts": null }, { "app.ts": "terse\n" }],
      path: "app.ts",
      versions: { before: "deleted", lane: "changed" },
    },
    {
      name: "the first part changes a file the second deletes",
      writes: [{ "app.ts": "careful\n" }, { "app.ts": null }],
      path: "app.ts",
      versions: { before: "changed", lane: "deleted" },
    },
    {
      name: "both parts change a binary file",
      writes: [{ "logo.png": CAREFUL_LOGO }, { "logo.png": TERSE_LOGO }],
      path: "logo.png",
      versions: { before: "changed", lane: "changed" },
    },
    {
      name: "the first part deletes a binary file the second changes",
      writes: [{ "logo.png": null }, { "logo.png": TERSE_LOGO }],
      path: "logo.png",
      versions: { before: "deleted", lane: "changed" },
    },
  ])("keeps the conflict when $name", async ({ writes, path, versions }) => {
    await writeFile(join(taskPath, "logo.png"), LOGO);

    const { first, after, worktrees } = await mergedThenChecked(writes);

    for (const report of [first, after]) {
      expect(report).toMatchObject({
        checked: [
          { lane: "careful", outcome: "merged" },
          {
            lane: "terse",
            outcome: "conflict",
            paths: [path],
            hunks: 0,
            unmarked: [
              {
                path,
                names: [path],
                versions,
                from: { kind: "lane", lane: "careful" },
                edited: false,
                chosen: null,
              },
            ],
          },
        ],
        commit: null,
        failure: null,
      });
    }
    expect(await worktrees.lanesOfTask(TASK_ID)).toHaveLength(2);
  });

  it("keeps the conflict of a binary file once the text beside it is resolved", async () => {
    await writeFile(join(taskPath, "logo.png"), LOGO);

    const { first, after } = await mergedThenChecked(
      [
        { "app.ts": "careful\n", "logo.png": CAREFUL_LOGO },
        { "app.ts": "terse\n", "logo.png": TERSE_LOGO },
      ],
      () => writeFile(join(taskPath, "app.ts"), "careful\nterse\n"),
    );

    expect(first.checked[1]).toMatchObject({
      hunks: 1,
      marked: ["app.ts"],
      unmarked: [{ path: "logo.png", chosen: null }],
    });
    expect(after.checked[1]).toMatchObject({
      outcome: "conflict",
      hunks: 0,
      unmarked: [{ path: "logo.png", edited: false, chosen: null }],
    });
  });

  it("keeps the conflict of a text file too big to be read for markers", async () => {
    const big = "x"
      .repeat(1023)
      .concat("\n")
      .repeat(17 * 1024);
    await writeFile(join(taskPath, "data.txt"), `start\n${big}`);

    const { after } = await mergedThenChecked([
      { "data.txt": `careful\n${big}` },
      { "data.txt": `terse\n${big}` },
    ]);

    expect(after.checked[1]).toMatchObject({
      outcome: "conflict",
      unmarked: [
        { path: "data.txt", versions: { before: "changed", lane: "changed" } },
      ],
    });
  });

  async function choosing(
    writes: Record<string, string | Uint8Array | null>[],
  ) {
    const { merged, request } = await lanesSetAside(writes);
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });
    const report = merged.mock.calls[0]?.[0].outcome ?? GIT_FAILED;
    const lane = report.checked[1];
    const conflicts = lane?.outcome === "conflict" ? (lane.unmarked ?? []) : [];
    const before = lane?.outcome === "conflict" ? lane.before : "";
    const written: VersionWritten[] = [];
    const flows = bed.module.get(FlowService);
    return {
      conflicts,
      choose: async (
        version: "before" | "lane" | "as-is",
        { edited = false, path = conflicts[0]?.path } = {},
      ): Promise<VersionWritten | undefined> => {
        const conflict = conflicts.find((one) => one.path === path);
        if (conflict === undefined) {
          throw new Error("nothing to choose");
        }
        vi.spyOn(flows, "chooseVersion").mockImplementation(
          async (_, write) => {
            const place = CAREFUL;
            const choice = {
              taskId: TASK_ID,
              seq: 4,
              place,
              lane: "terse",
              before,
              conflict: { ...conflict, edited },
            };
            written.push(await write(choice));
            return "chosen";
          },
        );
        await bed.module.get(MergeChoiceService).choose({
          runId: RUN_ID,
          seq: 4,
          lane: "terse",
          path: conflict.path,
          version,
        });
        return written.at(-1);
      },
    };
  }

  it.each([
    { version: "before", logo: CAREFUL_LOGO },
    { version: "lane", logo: TERSE_LOGO },
  ] as const)(
    "writes the $version version of a binary file to the bit, and touches nothing else",
    async ({ version, logo }) => {
      await writeFile(join(taskPath, "logo.png"), LOGO);
      const { choose } = await choosing([
        { "logo.png": CAREFUL_LOGO },
        { "logo.png": TERSE_LOGO },
      ]);
      await writeFile(join(taskPath, "notes.md"), "mine\n");

      expect(await choose(version)).toBe("written");

      const read = await readFile(join(taskPath, "logo.png"));
      expect([...read]).toEqual([...logo]);
      expect(await readFile(join(taskPath, "notes.md"), "utf8")).toBe("mine\n");
      expect(await choose(version)).toBe("written");
    },
  );

  it("deletes the file, or brings it back, as chosen", async () => {
    const { choose } = await choosing([
      { "app.ts": null },
      { "app.ts": "terse\n" },
    ]);

    expect(await choose("before")).toBe("written");
    await expect(readFile(join(taskPath, "app.ts"))).rejects.toThrow("ENOENT");

    expect(await choose("lane")).toBe("written");
    expect(await readFile(join(taskPath, "app.ts"), "utf8")).toBe("terse\n");
  });

  it("keeps the mode of a file and the target of a link", async () => {
    await symlink("start", join(taskPath, "current"));
    const { merged, request } = await lanesSetAside([{}, {}], async (lanes) => {
      for (const [index, target] of ["careful", "terse"].entries()) {
        const lane = lanes[index] ?? "";
        await rm(join(lane, "current"));
        await symlink(target, join(lane, "current"));
      }
      await rm(join(lanes[0] ?? "", "app.ts"));
      await writeFile(join(lanes[1] ?? "", "app.ts"), "terse\n");
      await chmod(join(lanes[1] ?? "", "app.ts"), 0o755);
    });
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });
    const lane = merged.mock.calls[0]?.[0].outcome.checked[1];
    if (lane?.outcome !== "conflict") {
      throw new Error("no conflict");
    }
    expect(lane.unmarked?.map(({ path }) => path)).toEqual([
      "app.ts",
      "current",
    ]);
    const flows = bed.module.get(FlowService);
    for (const conflict of lane.unmarked ?? []) {
      vi.spyOn(flows, "chooseVersion").mockImplementation(async (_, write) => {
        const at = { taskId: TASK_ID, seq: 4, place: CAREFUL, lane: "terse" };
        expect(await write({ ...at, before: lane.before, conflict })).toBe(
          "written",
        );
        return "chosen";
      });
      await bed.module.get(MergeChoiceService).choose({
        runId: RUN_ID,
        seq: 4,
        lane: "terse",
        path: conflict.path,
        version: "lane",
      });
    }

    expect(await readlink(join(taskPath, "current"))).toBe("terse");
    const { mode } = await stat(join(taskPath, "app.ts"));
    expect(mode % 0o1000).toBe(0o755);
  });

  it("writes nothing over a file changed by hand until its version is chosen again", async () => {
    await writeFile(join(taskPath, "logo.png"), LOGO);
    const { choose } = await choosing([
      { "logo.png": CAREFUL_LOGO },
      { "logo.png": TERSE_LOGO },
    ]);
    await writeFile(join(taskPath, "logo.png"), "by hand");

    expect(await choose("lane")).toBe("edited");
    expect(await readFile(join(taskPath, "logo.png"), "utf8")).toBe("by hand");

    expect(await choose("as-is", { edited: true })).toBe("written");
    expect(await readFile(join(taskPath, "logo.png"), "utf8")).toBe("by hand");

    expect(await choose("lane", { edited: true })).toBe("written");
    const read = await readFile(join(taskPath, "logo.png"));
    expect([...read]).toEqual([...TERSE_LOGO]);
  });

  async function twoFilesToChoose() {
    await writeFile(join(taskPath, "icon.png"), LOGO);
    await writeFile(join(taskPath, "logo.png"), LOGO);
    return choosing([
      { "icon.png": CAREFUL_LOGO, "logo.png": CAREFUL_LOGO },
      { "icon.png": TERSE_LOGO, "logo.png": TERSE_LOGO },
    ]);
  }

  it("still sees a file changed by hand once the version of another file was chosen", async () => {
    const { choose } = await twoFilesToChoose();
    await writeFile(join(taskPath, "logo.png"), "by hand");

    expect(await choose("lane", { path: "icon.png" })).toBe("written");

    expect(await choose("lane", { path: "logo.png" })).toBe("edited");
    expect(await readFile(join(taskPath, "logo.png"), "utf8")).toBe("by hand");
  });

  it("notes nothing of a chosen version git could not write", async () => {
    const { choose } = await twoFilesToChoose();
    const noted = git(root, "for-each-ref", "refs/verdikt");
    const failing = vi
      .spyOn(bed.module.get(GitService), "writeTree")
      .mockResolvedValue(false);

    expect(await choose("lane", { path: "icon.png" })).toBe("failed");

    failing.mockRestore();
    expect(noted).not.toBe("");
    expect(git(root, "for-each-ref", "refs/verdikt")).toBe(noted);
  });

  it("asks for one choice over a file that takes the place of a folder another part changed", async () => {
    await mkdir(join(taskPath, "docs"));
    await writeFile(join(taskPath, "docs", "plan.md"), "plan\n");
    const { merged, request } = await lanesSetAside([{}, {}], async (lanes) => {
      const [first = "", second = ""] = lanes;
      await rm(join(first, "docs"), { recursive: true });
      await writeFile(join(first, "docs"), "one file\n");
      await writeFile(join(second, "docs", "plan.md"), "terse\n");
    });
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });

    expect(merged.mock.calls[0]?.[0].outcome.checked[1]).toMatchObject({
      outcome: "conflict",
      unmarked: [
        { names: ["docs", "docs/plan.md"], versions: null, chosen: null },
      ],
    });
  });

  it("asks for one choice over files renamed apart, with no version to give", async () => {
    const text = "one\ntwo\nthree\nfour\n";
    await writeFile(join(taskPath, "plan.md"), text);
    const { conflicts } = await choosing([
      { "plan.md": null, "plan-a.md": text },
      { "plan.md": null, "plan-b.md": text },
    ]);

    expect(conflicts).toMatchObject([
      {
        names: ["plan-a.md", "plan-b.md", "plan.md"],
        versions: null,
        chosen: null,
      },
    ]);
  });

  it("names the task when it is the only one that changed the file before", async () => {
    await writeFile(join(taskPath, "logo.png"), LOGO);
    const { merged, request } = await lanesSetAside([
      { "api.ts": "api\n" },
      { "logo.png": TERSE_LOGO },
    ]);
    await writeFile(join(taskPath, "logo.png"), CAREFUL_LOGO);
    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });

    expect(merged.mock.calls[0]?.[0].outcome.checked[1]).toMatchObject({
      unmarked: [{ path: "logo.png", from: { kind: "task" } }],
    });
  });

  it("keeps an ordinary text conflict as it was, with nothing to choose", async () => {
    const { first, after } = await mergedThenChecked([
      { "app.ts": "careful\n" },
      { "app.ts": "terse\n" },
    ]);

    for (const report of [first, after]) {
      expect(report.checked[1]).toStrictEqual({
        lane: "terse",
        outcome: "conflict",
        paths: ["app.ts"],
        hunks: 1,
        marked: ["app.ts"],
        unmarked: [],
        before: expect.any(String),
      });
    }
  });

  it("merges two parts into the task's files without moving its HEAD, its branch or its index, and leaves no lane worktree behind", async () => {
    const { merged, worktrees, request } = await lanesSetAside([
      { "api.ts": "api\n" },
      { "web.ts": "web\n" },
    ]);
    const head = git(taskPath, "rev-parse", "HEAD");
    const branch = git(taskPath, "symbolic-ref", "HEAD");
    const index = git(taskPath, "ls-files", "--stage");

    bed.events.publish(new FlowMergeRequestedEvent(request));
    await vi.waitFor(() => {
      expect(merged).toHaveBeenCalledTimes(1);
    });

    expect(merged.mock.calls[0]?.[0].outcome).toStrictEqual({
      checked: [
        { lane: "careful", outcome: "merged", conflict: null },
        { lane: "terse", outcome: "merged", conflict: null },
      ],
      commit: expect.any(String),
      failure: null,
    });
    expect(await readFile(join(taskPath, "api.ts"), "utf8")).toBe("api\n");
    expect(await readFile(join(taskPath, "web.ts"), "utf8")).toBe("web\n");
    expect(git(taskPath, "rev-parse", "HEAD")).toBe(head);
    expect(git(taskPath, "symbolic-ref", "HEAD")).toBe(branch);
    expect(git(taskPath, "ls-files", "--stage")).toBe(index);
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
    const listed = git(root, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((line) => line.startsWith("worktree "));
    expect(listed).toEqual([`worktree ${root}`, `worktree ${taskPath}`]);
  });
});
