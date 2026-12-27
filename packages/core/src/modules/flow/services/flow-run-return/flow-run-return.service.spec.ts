import { spawnSync } from "node:child_process";

import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { RerunStepCommand } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command";
import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { WorkFromRunCommand } from "@repo/core/modules/flow/commands/work-from-run/work-from-run.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { GetRestartCodeQuery } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.query";
import { GetWorkFromQuery } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.query";
import { ListRunCodesQuery } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import { GIT_ENV } from "@repo/core/test-utils/checkpoint-testing";
import {
  bootFlowCode,
  type FlowCodeBed,
  GIT_WAIT,
} from "@repo/core/test-utils/flow-run-code-testing";
import { addFlowSession } from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000020";
const SHIP = ".verdikt/flows/ship.yaml";
const OK = "#!/bin/sh\nexit 0\n";

const PLAN_AND_CODE = `steps:
  - run: ./scripts/plan.sh
  - run: ./scripts/code.sh
`;

const COMPARE = `steps:
  - run: ./scripts/code.sh
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
  - run: ./scripts/check.sh
`;

const FILES = {
  "app.ts": "start\n",
  "scripts/plan.sh": OK,
  "scripts/code.sh": OK,
  "scripts/check.sh": OK,
  ".claude/skills/judge/SKILL.md": "# Judge\n",
  [SHIP]: PLAN_AND_CODE,
  ".verdikt/flows/compare.yaml": COMPARE,
  ".verdikt/flows/judged.yaml": `steps:
  - run: ./scripts/plan.sh
  - skill: judge
`,
  ".verdikt/flows/parent.yaml": `steps:
  - run: ./scripts/check.sh
  - flow: ship
`,
};

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", args, { cwd, env: GIT_ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
  return String(ran.stdout).trimEnd();
}

describe("the code a flow run comes back to, on this device's git and disk", () => {
  let open: FlowCodeBed;

  beforeEach(async () => {
    open = await bootFlowCode({ taskId: TASK_ID, files: FILES, git });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await open.close();
  });

  function branchNow(): string {
    return git(open.root(), "branch", "--show-current");
  }

  function commit(message: string): void {
    git(open.root(), "add", "--all");
    git(open.root(), "commit", "--quiet", "-m", message);
  }

  function restart(run: FlowRunAggregate, index: number) {
    return open.bed.commands.execute(
      new RestartRunCommand({ runId: run.id, index, args: null }),
    );
  }

  function restartCode(run: FlowRunAggregate, index: number) {
    return open.bed.queries.execute(
      new GetRestartCodeQuery({ runId: run.id, index }),
    );
  }

  function workFrom(
    run: FlowRunAggregate,
    beforeRestart: number | null = null,
  ) {
    return open.bed.commands.execute(
      new WorkFromRunCommand({
        taskId: TASK_ID,
        runId: run.id,
        beforeRestart,
      }),
    );
  }

  function codes() {
    return open.bed.queries.execute(new ListRunCodesQuery({ taskId: TASK_ID }));
  }

  async function shipped(): Promise<FlowRunAggregate> {
    await open.launched("/ship");
    await open.step(1, { files: { "plan.ts": "planned\n" } });
    await open.step(2, {
      files: { "code.ts": "coded\n", "app.ts": "coded\n" },
    });
    return open.over("r1");
  }

  async function secondRun(first: FlowRunAggregate): Promise<FlowRunAggregate> {
    await open.put({ [SHIP]: PLAN_AND_CODE.replace("code.sh", "check.sh") });
    await open.bed.commands.execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        runId: first.id,
        from: "worktree",
        ab: null,
      }),
    );
    await open.step(3, { files: { "second.ts": "second\n" } });
    return open.over("r2");
  }

  async function compared(): Promise<FlowRunAggregate> {
    await open.launched("/compare");
    await open.step(1, { files: { "app.ts": "careful\n" } });
    await open.step(2, { files: { "app.ts": "terse\n" } });
    await open.chosen(await open.runOf("r1"), "careful");
    await open.step(3, { files: { "checked.ts": "checked\n" } });
    return open.over("r1");
  }

  async function working(): Promise<void> {
    await addFlowSession(open.bed, {
      ...firstSessionOf(TASK_ID),
      id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      taskId: TASK_ID,
      prompt: "Tidy up",
    });
    const sessions = open.bed.module.get(SessionService);
    const views = (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
    vi.spyOn(sessions, "forTasks").mockResolvedValue(
      new Map([
        [TASK_ID, views.map((view) => ({ ...view, status: "working" }))],
      ]),
    );
  }

  function workFromView(runId: string) {
    return open.bed.queries.execute(
      new GetWorkFromQuery({ taskId: TASK_ID, runId, beforeRestart: null }),
    );
  }

  describe("restarted from a step", () => {
    it("starts from the files before the step, on its branch while nothing was committed, and lists what it was", async () => {
      const first = await shipped();
      const branch = branchNow();
      await open.put({ "loose.ts": "by hand\n" });

      await expect(restartCode(first, 1)).resolves.toEqual({
        branch,
        created: false,
        isThere: true,
        blocked: null,
        after: "plan",
      });
      await expect(restart(first, 1)).resolves.not.toBeNull();

      expect(branchNow()).toBe(branch);
      expect(await open.textOf("plan.ts")).toBe("planned\n");
      expect(await open.textOf("app.ts")).toBe("start\n");
      expect(await open.textOf("code.ts")).toBeNull();
      expect(await open.textOf("loose.ts")).toBeNull();
      await expect(codes()).resolves.toEqual([
        { runId: first.id, beforeRestart: 1, branch, source: "checkpoint" },
        { runId: first.id, beforeRestart: null, branch, source: "worktree" },
      ]);

      await open.step(3, { files: { "app.ts": "coded again\n" } });
      await open.over("r1");
      await expect(workFrom(first, 1)).resolves.toBe(branch);
      expect(await open.textOf("app.ts")).toBe("coded\n");
      expect(await open.textOf("loose.ts")).toBe("by hand\n");
    });

    it("names the step before it, not the last one a former round played", async () => {
      const first = await shipped();
      await restart(first, 1);
      await open.step(3, { files: { "app.ts": "coded again\n" } });
      const again = await open.over("r1");

      await expect(restartCode(again, 1)).resolves.toMatchObject({
        after: "plan",
      });
      await expect(restartCode(again, 0)).resolves.toMatchObject({
        after: null,
      });
    });

    it("goes on a new branch once something was committed since the step", async () => {
      const first = await shipped();
      const branch = branchNow();
      commit("code");

      await expect(restartCode(first, 1)).resolves.toMatchObject({
        branch: `${branch}-restart-1`,
        created: true,
      });
      await restart(first, 1);

      expect(branchNow()).toBe(`${branch}-restart-1`);
      expect(git(open.root(), "log", "-1", "--format=%s", branch)).toBe("code");
      expect(await open.textOf("code.ts")).toBeNull();
    });

    it("resumes on its own branch after the user worked from another run, which comes back whole", async () => {
      const first = await shipped();
      const branch = branchNow();
      await open.put({ "loose.ts": "by hand\n" });
      const second = await secondRun(first);
      await expect(workFrom(first)).resolves.toBe(branch);
      expect(await open.textOf("loose.ts")).toBe("by hand\n");
      expect(await open.textOf("second.ts")).toBeNull();

      await expect(restartCode(second, 1)).resolves.toMatchObject({
        branch: `${branch}-run-2`,
        created: false,
        isThere: false,
      });
      await restart(second, 1);

      expect(branchNow()).toBe(`${branch}-run-2`);
      expect(await open.textOf("loose.ts")).toBeNull();
      expect(await open.textOf("second.ts")).toBeNull();
      await expect(codes()).resolves.toMatchObject([
        { runId: first.id, beforeRestart: null, branch, source: "checkpoint" },
        { runId: second.id, beforeRestart: 1, source: "checkpoint" },
        { runId: second.id, beforeRestart: null, source: "worktree" },
      ]);
      await open.step(4);
      await open.over("r2");

      await expect(workFrom(first)).resolves.toBe(branch);
      expect(branchNow()).toBe(branch);
      expect(await open.textOf("code.ts")).toBe("coded\n");
      expect(await open.textOf("loose.ts")).toBe("by hand\n");
    });

    it("starts a skill step again from the files before it", async () => {
      await open.launched("/judged");
      await open.step(1, { files: { "plan.ts": "planned\n" } });
      const first = await vi.waitUntil(async () => {
        const run = await open.runOf("r1");
        return run.steps.length > 1 ? run : null;
      }, GIT_WAIT);
      await vi.waitUntil(() => restartCode(first, 1), GIT_WAIT);
      await open.bed.commands.execute(new StopRunCommand({ runId: first.id }));
      await open.over("r1");
      await open.put({ "judged.ts": "judged\n" });

      await restart(first, 1);

      expect(await open.textOf("plan.ts")).toBe("planned\n");
      expect(await open.textOf("judged.ts")).toBeNull();
    });

    it("starts the step after the variants from the one that was kept", async () => {
      const first = await compared();
      expect(await open.textOf("app.ts")).toBe("careful\n");

      await restart(first, 2);

      expect(await open.textOf("app.ts")).toBe("careful\n");
      expect(await open.textOf("checked.ts")).toBeNull();
      await expect(codes()).resolves.toMatchObject([
        { beforeRestart: 1, source: "checkpoint" },
        { beforeRestart: null, source: "worktree" },
      ]);
    });

    it("tries the variants again from the files before them, and keeps another one", async () => {
      const first = await compared();

      await restart(first, 0);
      expect(await open.textOf("app.ts")).toBe("start\n");
      await open.step(4, { files: { "app.ts": "careful two\n" } });
      await open.step(5, { files: { "app.ts": "terse two\n" } });
      await open.chosen(first, "terse");
      await vi.waitUntil(() => open.started[5], GIT_WAIT);

      expect(await open.textOf("app.ts")).toBe("terse two\n");
      await expect(codes()).resolves.toMatchObject([
        { beforeRestart: 1, source: "checkpoint" },
        { beforeRestart: null, source: "worktree" },
      ]);
    });

    it("starts a step of a sub-flow from the files before it", async () => {
      await open.launched("/parent");
      await open.step(1, { files: { "checked.ts": "checked\n" } });
      await open.step(2, { files: { "plan.ts": "planned\n" } });
      const failed = await open.step(3, {
        files: { "code.ts": "half\n" },
        status: "failed",
      });
      const first = await open.runOf("r1");
      const runs = open.bed.module.get<symbol, FlowRunRepositoryPort>(
        FLOW_RUN_REPOSITORY,
      );
      const child = await vi.waitUntil(async () => {
        const run = await runs.getById(failed.runId);
        return run?.stepAt(failed.seq)?.isIn("failed") === true ? run : null;
      }, GIT_WAIT);
      expect(child.parent()?.runId).toBe(first.id);

      await expect(restart(child, 1)).resolves.not.toBeNull();

      expect(await open.textOf("checked.ts")).toBe("checked\n");
      expect(await open.textOf("plan.ts")).toBe("planned\n");
      expect(await open.textOf("code.ts")).toBeNull();
      await expect(codes()).resolves.toMatchObject([
        { runId: first.id, beforeRestart: 1 },
        { runId: first.id, beforeRestart: null },
      ]);
    });

    it("leaves the files as they are when the run has no checkpoint", async () => {
      const first = await shipped();
      const refs = git(
        open.root(),
        "for-each-ref",
        "--format=%(refname)",
        "refs/verdikt",
      );
      for (const ref of refs.split("\n")) {
        git(open.root(), "update-ref", "-d", ref);
      }

      await expect(restartCode(first, 1)).resolves.toBeNull();
      await expect(restart(first, 1)).resolves.not.toBeNull();

      expect(await open.textOf("code.ts")).toBe("coded\n");
      await expect(codes()).resolves.toHaveLength(1);
    });

    it("puts the files back at the next launch when Verdikt closed before the restart was saved", async () => {
      const first = await shipped();
      const branch = branchNow();
      commit("code");
      await open.put({ "loose.ts": "by hand\n" });
      const runs = open.bed.module.get<symbol, FlowRunRepositoryPort>(
        FLOW_RUN_REPOSITORY,
      );
      const saving = Promise.withResolvers<void>();
      vi.spyOn(runs, "save").mockImplementationOnce(() => {
        saving.resolve();
        return new Promise(() => {});
      });
      void restart(first, 1);
      await saving.promise;
      expect(branchNow()).toBe(`${branch}-restart-1`);

      await open.flows.onApplicationBootstrap();

      expect(branchNow()).toBe(branch);
      expect(await open.textOf("code.ts")).toBe("coded\n");
      expect(await open.textOf("loose.ts")).toBe("by hand\n");
      await expect(codes()).resolves.toEqual([
        { runId: first.id, beforeRestart: null, branch, source: "worktree" },
      ]);
      await expect(
        open.bed.module.get(CheckpointService).wasPutBack(TASK_ID),
      ).resolves.toBe(true);
    });

    it("changes neither the run nor the files when the run cannot be saved", async () => {
      const first = await shipped();
      const runs = open.bed.module.get<symbol, FlowRunRepositoryPort>(
        FLOW_RUN_REPOSITORY,
      );
      vi.spyOn(runs, "save").mockRejectedValueOnce(new Error("disk full"));

      await expect(restart(first, 1)).rejects.toThrow("disk full");

      expect(await open.textOf("code.ts")).toBe("coded\n");
      expect((await open.runOf("r1")).steps).toHaveLength(2);
      await expect(codes()).resolves.toHaveLength(1);
    });
  });

  it("changes neither the files nor the branch when a failed step is tried again", async () => {
    await open.launched("/ship");
    await open.step(1, { files: { "plan.ts": "planned\n" } });
    const failed = await open.step(2, {
      files: { "code.ts": "half\n" },
      status: "failed",
    });
    const branch = branchNow();
    await vi.waitUntil(
      async () =>
        (await open.runOf("r1")).stepAt(failed.seq)?.isIn("failed") === true,
      GIT_WAIT,
    );

    await open.bed.commands.execute(
      new RerunStepCommand({ runId: failed.runId, seq: failed.seq }),
    );

    expect(branchNow()).toBe(branch);
    expect(await open.textOf("code.ts")).toBe("half\n");
    await expect(codes()).resolves.toHaveLength(1);
  });

  describe("refuses, and changes nothing", () => {
    it("to restart while a session of the task works", async () => {
      const first = await shipped();
      await working();

      await expect(restart(first, 1)).rejects.toThrow(
        "The session “Tidy up” is at work in this task",
      );

      expect(await open.textOf("code.ts")).toBe("coded\n");
      expect((await open.runOf("r1")).isOver()).toBe(true);
    });

    it("to work from a run while a session of the task works", async () => {
      const first = await shipped();
      await secondRun(first);
      await working();

      await expect(workFromView(first.id)).resolves.toMatchObject({
        blocked: expect.stringContaining("The session “Tidy up” is at work"),
      });
      await expect(workFrom(first)).rejects.toThrow(
        "The session “Tidy up” is at work in this task",
      );

      expect(await open.textOf("second.ts")).toBe("second\n");
    });

    it("to work from a run while one is not over", async () => {
      const first = await shipped();
      const second = await secondRun(first);
      await restart(second, 1);

      const reason =
        "A run of this task is not over: wait for its end or stop it first.";
      await expect(workFromView(first.id)).resolves.toMatchObject({
        blocked: reason,
      });
      await expect(restartCode(first, 1)).resolves.toMatchObject({
        blocked: expect.stringContaining("Another run of this task"),
      });
      await expect(workFrom(first)).rejects.toThrow(
        "A run of this task is not over: wait for its end or stop it first.",
      );
      await expect(restart(first, 1)).rejects.toThrow(
        "Another run of this task is not over",
      );
    });
  });

  it("changes nothing when asked to work from the run already in the worktree", async () => {
    const first = await shipped();
    await restart(first, 1);
    await open.step(3, { files: { "code.ts": "coded again\n" } });
    await open.over("r1");
    await workFrom(first, 1);
    await workFrom(first);
    await open.put({ "loose.ts": "by hand\n" });

    await expect(workFrom(first)).resolves.toBeNull();

    expect(await open.textOf("code.ts")).toBe("coded again\n");
    expect(await open.textOf("loose.ts")).toBe("by hand\n");
  });

  it("says on which branch a run would come back, and answers nothing for one it does not know", async () => {
    const first = await shipped();
    const branch = branchNow();
    await secondRun(first);
    await expect(workFromView(first.id)).resolves.toEqual({
      branch,
      created: false,
      blocked: null,
    });
    await expect(workFromView("gone")).resolves.toBeNull();
  });
});
