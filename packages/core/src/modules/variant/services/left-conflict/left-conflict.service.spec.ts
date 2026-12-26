import { EventBus, ofType } from "@nestjs/cqrs";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { PutBackMergeCommand } from "@repo/core/modules/variant/commands/put-back-merge/put-back-merge.command";
import { GetLeftConflictQuery } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.query";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  restartRunOf,
  seedNextRun,
  storedRunOf,
  stopRunOf,
} from "@repo/core/test-utils/flow-run-testing";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const PART = "#!/bin/sh\nexit 0\n";

const PARTS = `steps:
  - run: ./scripts/part.sh
    id: parts
    foreach: |
      api
      web
      docs
    workspace: own
  - merge: all
  - run: ./scripts/part.sh
    id: ship
`;

type FlowRun = Awaited<ReturnType<typeof storedRunOf>>;

const LEFT = {
  seq: 4,
  paths: ["app.ts"],
  lanes: [],
  place: null,
  playedSince: false,
};

const BEFORE = {
  "app.ts": "start\n",
  "old.ts": "old\n",
  "notes.md": "notes\n",
};

describe("LeftConflictService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let started: number[];
  let root: string;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    started = [];
    root = "";
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe(({ props }) => started.push(props.seq));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "parts", text: PARTS },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/part.sh": PART });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/part.sh",
      content: PART,
      fingerprint: trust.fingerprintOf(PART),
    });
    const worktrees = bed.module.get(WorktreeService);
    const read = worktrees.probeFiles.bind(worktrees);
    vi.spyOn(worktrees, "probeFiles").mockImplementation(
      async (taskId, request) => {
        const text = bed.git.filesOf(root);
        await read(taskId, request);
        return request.paths.map((path) => {
          const file = text.get(path) ?? null;
          return file === null ? null : new TextEncoder().encode(file);
        });
      },
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function files(): Map<string, string> {
    return bed.git.filesOf(root);
  }

  async function partsEnd(
    runId: string,
    seqs: readonly number[],
  ): Promise<void> {
    const writes: Record<string, string | null>[] = [
      { "app.ts": "api\n", "api.ts": "api\n", "old.ts": null },
      { "app.ts": "web\n" },
      { "app.ts": "docs\n", "docs.md": "docs\n" },
    ];
    for (const [index, seq] of seqs.entries()) {
      const lane = await bed.module
        .get(WorktreeService)
        .laneAt({ taskId: TASK_ID, runId, seq });
      const inLane = bed.git.filesOf(lane?.path ?? "");
      for (const [path, text] of Object.entries(writes[index] ?? {})) {
        if (text === null) {
          inLane.delete(path);
        } else {
          inLane.set(path, text);
        }
      }
      await flows.scriptStepEnded({
        runId,
        seq,
        status: "success",
        outputs: {},
      });
    }
  }

  async function atTheMerge(): Promise<string> {
    const worktrees = bed.module.get(WorktreeService);
    const placed = vi.spyOn(worktrees, "placeOf");
    placed.mockImplementation(async (taskId) => {
      const place = await WorktreeService.prototype.placeOf.call(
        worktrees,
        taskId,
      );
      if (place !== null && root === "") {
        root = place.path;
        for (const [path, text] of Object.entries(BEFORE)) {
          files().set(path, text);
        }
      }
      return place;
    });
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt: "/parts",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(started).toEqual([1, 2, 3]);
    });
    const [run] = await flows.taskRuns([TASK_ID]);
    return run?.runId ?? "";
  }

  async function conflictOpen(runId: string, seq = 4): Promise<void> {
    await vi.waitFor(async () => {
      expect(
        (await storedRunOf(bed.module, runId)).stepAt(seq + 1)?.sessionId,
      ).toBeTruthy();
    });
  }

  async function inConflict(): Promise<string> {
    const runId = await atTheMerge();
    await partsEnd(runId, [1, 2, 3]);
    await conflictOpen(runId);
    return runId;
  }

  async function stopped(): Promise<string> {
    const runId = await inConflict();
    await expect(stopRunOf(bed.module, runId)).resolves.toBe(true);
    return runId;
  }

  function said() {
    return bed.queries.execute(new GetLeftConflictQuery({ taskId: TASK_ID }));
  }

  function putBack() {
    return bed.commands.execute(new PutBackMergeCommand({ taskId: TASK_ID }));
  }

  function refs(part: string): string[] {
    return bed.git.refsOf(root).filter((ref) => ref.includes(part));
  }

  it("says nothing while the run plays, and the files that hold a conflict once it is stopped", async () => {
    const runId = await inConflict();
    await expect(said()).resolves.toBeNull();

    await stopRunOf(bed.module, runId);

    await expect(said()).resolves.toStrictEqual({
      files: ["app.ts"],
      restorable: true,
    });
    expect(files().get("app.ts")).toContain("<<<<<<<");
  });

  it("says nothing any more once the user fixed the file by hand, and says it again when the markers come back", async () => {
    await stopped();
    const marked = files().get("app.ts") ?? "";

    files().set("app.ts", "fixed\n");
    await expect(said()).resolves.toBeNull();
    expect(refs(".wrote-")).toHaveLength(1);

    files().set("app.ts", marked);
    await expect(said()).resolves.toMatchObject({ restorable: true });
  });

  it("puts back only the files the merge wrote, as they were before it, and drops its refs", async () => {
    await stopped();
    files().set("notes.md", "mine\n");
    files().set("new.ts", "mine too\n");

    const answer = await putBack();

    expect(answer).toStrictEqual({
      outcome: "put-back",
      kept: {
        paths: ["api.ts", "app.ts", "old.ts"],
        commit: expect.any(String),
      },
    });
    expect(Object.fromEntries(files())).toStrictEqual({
      ...BEFORE,
      "notes.md": "mine\n",
      "new.ts": "mine too\n",
    });
    await expect(said()).resolves.toBeNull();
    expect(refs(".merge-")).toEqual([]);
    expect(refs(".wrote-")).toEqual([]);
  });

  it("keeps what it replaces under a ref, a file the user changed since included", async () => {
    await stopped();
    const mine = `mine\n${files().get("app.ts") ?? ""}`;
    files().set("app.ts", mine);

    const answer = await putBack();

    const commit = answer.kept?.commit;
    expect(refs("refs/verdikt/replaced/")).toEqual([
      `refs/verdikt/replaced/${TASK_ID}/${commit ?? ""}`,
    ]);
    const blob = await bed.git.treeFile({
      root,
      git: "git",
      commit: commit ?? "",
      path: "app.ts",
      maxBytes: 1000,
    });
    expect(new TextDecoder().decode(blob?.bytes ?? new Uint8Array())).toBe(
      mine,
    );
  });

  it("puts back once on a double click", async () => {
    await stopped();

    const answers = await Promise.all([putBack(), putBack()]);

    expect(answers).toMatchObject([
      { outcome: "put-back", kept: { commit: expect.any(String) } },
      { outcome: "put-back", kept: null },
    ]);
    expect(refs("refs/verdikt/replaced/")).toHaveLength(1);
  });

  it.each([
    "snapshot",
    "takePaths",
    "commitTree",
    "setRef",
    "writeTree",
  ] as const)(
    "changes nothing and keeps the button when git refuses %s, then puts back on another click",
    async (call) => {
      await stopped();
      const marked = files().get("app.ts");
      const refused = vi.spyOn(bed.git, call);
      refused.mockResolvedValue(
        call === "setRef" || call === "writeTree" ? false : null,
      );

      await expect(putBack()).resolves.toStrictEqual({
        outcome: "failed",
        kept: null,
      });

      expect(files().get("app.ts")).toBe(marked);
      await expect(said()).resolves.toMatchObject({ restorable: true });
      refused.mockRestore();
      await expect(putBack()).resolves.toMatchObject({ outcome: "put-back" });
      expect(files().get("app.ts")).toBe("start\n");
    },
  );

  it("writes no conflict when git cannot note what the merge writes", async () => {
    const runId = await atTheMerge();
    const set = bed.git.setRef.bind(bed.git);
    vi.spyOn(bed.git, "setRef").mockImplementation((input) =>
      input.ref.includes(".wrote-") ? Promise.resolve(false) : set(input),
    );
    await partsEnd(runId, [1, 2, 3]);

    await vi.waitFor(async () => {
      expect(
        (await storedRunOf(bed.module, runId)).stepAt(4)?.merge?.failure,
      ).toBe("git");
    });
    expect(files().get("app.ts")).toBe("start\n");
  });

  it("drops the note of a merge once it is done", async () => {
    const runId = await inConflict();
    files().set("app.ts", "api\nweb\ndocs\n");
    expect(refs(".wrote-")).toHaveLength(1);
    const run = await storedRunOf(bed.module, runId);
    await flows.next({
      sessionId: run.stepAt(5)?.sessionId ?? "",
      fromStep: 5,
    });

    await conflictOpenOrDone(runId);
    expect(refs(".wrote-")).toEqual([]);
  });

  async function conflictOpenOrDone(runId: string): Promise<void> {
    await vi.waitFor(async () => {
      const run = await storedRunOf(bed.module, runId);
      const last = run.currentStep();
      if (last?.parentSeq === 4 && last.seq > 5) {
        files().set("app.ts", "api\nweb\ndocs\n");
        await flows.next({
          sessionId: last.sessionId ?? "",
          fromStep: last.seq,
        });
      }
      expect(last?.stepId).toBe("ship");
      expect(refs(".merge-4")).toEqual([]);
    });
  }

  it("goes back before the first conflict when a second one was written after it", async () => {
    const runId = await inConflict();
    files().set("app.ts", "api\nweb\n");
    files().set("notes.md", "by the agent\n");
    await flows.next({
      sessionId:
        (await storedRunOf(bed.module, runId)).stepAt(5)?.sessionId ?? "",
      fromStep: 5,
    });
    await conflictOpen(runId, 5);
    await stopRunOf(bed.module, runId);

    await expect(putBack()).resolves.toMatchObject({
      kept: { paths: ["api.ts", "app.ts", "old.ts"] },
    });

    expect(Object.fromEntries(files())).toStrictEqual({
      ...BEFORE,
      "notes.md": "by the agent\n",
    });
  });

  it("says a conflict the merge wrote while the run was being stopped", async () => {
    const runId = await atTheMerge();
    const write = bed.git.writeTree.bind(bed.git);
    const written = Promise.withResolvers<void>();
    const goesOn = Promise.withResolvers<void>();
    vi.spyOn(bed.git, "writeTree").mockImplementationOnce(async (input) => {
      const done = await write(input);
      written.resolve();
      await goesOn.promise;
      return done;
    });
    await partsEnd(runId, [1, 2, 3]);
    await written.promise;
    await stopRunOf(bed.module, runId);
    goesOn.resolve();

    await vi.waitFor(async () => {
      expect(await said()).toStrictEqual({
        files: ["app.ts"],
        restorable: true,
      });
    });
    expect((await storedRunOf(bed.module, runId)).status).toBe("canceled");
  });

  it("puts nothing back while the run plays again", async () => {
    const runId = await stopped();
    vi.spyOn(flows, "leftConflicts").mockResolvedValueOnce(
      await flows.leftConflicts(TASK_ID),
    );
    await restartRunOf(bed.module, { runId, index: 1 });

    await expect(putBack()).resolves.toStrictEqual({
      outcome: "playing",
      kept: null,
    });

    expect(files().get("app.ts")).toContain("<<<<<<<");
  });

  it("goes back before the first merge when a restart merged again over the markers", async () => {
    const runId = await stopped();
    await restartRunOf(bed.module, { runId, index: 1 });
    await conflictOpen(runId, 6);
    await stopRunOf(bed.module, runId);
    expect(refs(".wrote-")).toHaveLength(2);

    await expect(putBack()).resolves.toMatchObject({ outcome: "put-back" });

    expect(Object.fromEntries(files())).toStrictEqual(BEFORE);
    expect(refs(".wrote-")).toEqual([]);
  });

  it("keeps a fix by hand made before a restart merged again", async () => {
    const runId = await stopped();
    files().set("app.ts", "fixed\n");
    await restartRunOf(bed.module, { runId, index: 1 });
    await conflictOpen(runId, 6);
    await stopRunOf(bed.module, runId);

    await putBack();

    expect(files().get("app.ts")).toBe("fixed\n");
  });

  it.each([
    [true, "failed"],
    [false, "playing"],
  ])(
    "still says the conflict once a newer run was started (over: %s), without offering to put the files back",
    async (over, outcome) => {
      const after = await stopped();
      await seedNextRun(bed.module, {
        id: "0190a3c2-7b1e-7c00-8000-0000000000b2",
        after,
        over,
      });

      await expect(said()).resolves.toStrictEqual({
        files: ["app.ts"],
        restorable: false,
      });
      await expect(putBack()).resolves.toStrictEqual({ outcome, kept: null });
      expect(files().get("app.ts")).toContain("<<<<<<<");
    },
  );

  it.each([true, false])(
    "says the conflict of a sub-flow, and offers to put its files back once its parent is over too (over: %s)",
    async (over) => {
      const runId = await atTheMerge();
      const child = "0190a3c2-7b1e-7c00-8000-0000000000c3";
      await seedNextRun(bed.module, {
        id: child,
        after: runId,
        over: true,
        child: true,
      });
      const { constructor } = await storedRunOf(bed.module, child);
      vi.spyOn(
        constructor.prototype as FlowRun,
        "leftConflicts",
      ).mockImplementation(function conflictsOf(this: FlowRun) {
        return this.id === child ? [LEFT] : [];
      });
      if (over) {
        await stopRunOf(bed.module, runId);
      }

      await expect(flows.leftConflicts(TASK_ID)).resolves.toMatchObject([
        { runId: child, latest: over },
      ]);
    },
  );

  it("says nothing once the task's worktree was removed, as an archive does", async () => {
    await stopped();
    await expect(
      bed.module.get(WorktreeService).remove({
        taskId: TASK_ID,
        repoRoot: FLOW_BED_ROOT,
        discardUncommitted: true,
      }),
    ).resolves.toMatchObject({ git: "unregistered", stopped: null });

    await expect(said()).resolves.toBeNull();
    await expect(putBack()).resolves.toStrictEqual({
      outcome: "put-back",
      kept: null,
    });
  });
});
