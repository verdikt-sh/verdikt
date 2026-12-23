import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ChangeFlowCommand } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
  flowChangesOf,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECOND_TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000002";
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const BUILD = "steps:\n  - run: ./scripts/build.sh\n";

describe("ChangeFlowCommand", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      current: "ada/tidy",
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: {
        ".verdikt/flows/build.yaml": BUILD,
        "scripts/build.sh": "echo build\n",
      },
    });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "build", text: BUILD },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/build.sh": "echo build\n",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function change(flowId: string, id = TASK_ID) {
    return bed.commands.execute(
      new ChangeFlowCommand({
        id,
        orgId: null,
        flowId,
        request: "Run the tests\nbefore the build",
        session: firstSessionOf(id),
      }),
    );
  }

  it("starts a task on the repo's own checkout and branch, whose session is given the flow, its scripts and the request", async () => {
    const task = await change(`project:${FLOW_BED_ROOT}:build`);

    expect(task.title).toBe("Change /build: Run the tests");
    expect(task.worktree).toMatchObject({
      kind: "checkout",
      status: "ready",
      path: FLOW_BED_ROOT,
    });
    expect(task.branch).toBe("ada/tidy");
    expect((await bed.worktreeRows.getById(TASK_ID))?.kind).toBe("checkout");
    await expect(
      bed.module.get(WorktreeService).uncommittedOf(TASK_ID),
    ).resolves.toBeNull();
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toEqual([]);
    expect(
      await bed.module.get(SessionService).firstPromptOf(TASK_ID),
    ).toContain(
      [
        "You are changing the Verdikt flow /build. The user asked:",
        "",
        "> Run the tests",
        "> before the build",
        "",
        "Files: .verdikt/flows/build.yaml and the scripts its steps run: scripts/build.sh.",
        `You are in ${FLOW_BED_ROOT}, on the branch ada/tidy.`,
      ].join("\n"),
    );
  });

  it("keeps the flow's file as it was when the change was asked, with the task and its session", async () => {
    await change(`project:${FLOW_BED_ROOT}:build`);

    const changes = await flowChangesOf(bed, `project:${FLOW_BED_ROOT}:build`);

    expect(changes?.lastChange).toMatchObject({
      taskId: TASK_ID,
      sessionId: firstSessionOf(TASK_ID).id,
      comparison: {
        count: { added: 0, changed: 0, removed: 0, linksChanged: 0 },
      },
    });
  });

  it("starts a second change of a flow on the same checkout, beside the first", async () => {
    const flowId = `project:${FLOW_BED_ROOT}:build`;
    await change(flowId);

    const second = await change(flowId, SECOND_TASK_ID);

    expect(second.worktree).toMatchObject({
      status: "ready",
      path: FLOW_BED_ROOT,
    });
    const worktrees = await bed.module
      .get(WorktreeService)
      .forTasks([TASK_ID, SECOND_TASK_ID]);
    expect([...worktrees.values()].map(({ status }) => status)).toEqual([
      "ready",
      "ready",
    ]);
  });

  it("leaves no task behind when its checkout cannot be written down", async () => {
    vi.spyOn(bed.worktreeRows, "save").mockRejectedValue(new Error("full"));

    await expect(change(`project:${FLOW_BED_ROOT}:build`)).rejects.toThrow(
      "full",
    );

    expect(await bed.module.get(TaskService).summaries()).toEqual([]);
  });

  it("keeps the last change that started when the next one cannot", async () => {
    const flowId = `project:${FLOW_BED_ROOT}:build`;
    await change(flowId);
    vi.spyOn(bed.worktreeRows, "save").mockRejectedValue(new Error("full"));

    await expect(change(flowId, SECOND_TASK_ID)).rejects.toThrow("full");

    expect((await flowChangesOf(bed, flowId))?.lastChange?.taskId).toBe(
      TASK_ID,
    );
  });

  async function loseWorktreeOf(taskId: string): Promise<void> {
    const row = await bed.worktreeRows.getById(taskId);
    if (row === null) {
      throw new Error("the checkout was not written down");
    }
    await bed.worktreeRows.delete(row);
  }

  async function listedWorktrees() {
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    return new Map(tasks.map(({ id, worktree }) => [id, worktree]));
  }

  it("tries a change left without a worktree again on the repo's checkout, with no worktree nor branch of its own", async () => {
    await change(`project:${FLOW_BED_ROOT}:build`);
    await loseWorktreeOf(TASK_ID);
    const branches = await bed.git.branches({ git: "", root: FLOW_BED_ROOT });
    expect((await listedWorktrees()).get(TASK_ID)).toMatchObject({
      kind: "checkout",
      failure: "interrupted",
    });

    await bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID }));

    expect(await bed.worktreeRows.getById(TASK_ID)).toMatchObject({
      kind: "checkout",
      path: FLOW_BED_ROOT,
      status: "ready",
    });
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toEqual([]);
    await expect(
      bed.git.branches({ git: "", root: FLOW_BED_ROOT }),
    ).resolves.toEqual(branches);
  });

  it("refuses to try again a task without a worktree no flow change names any more", async () => {
    const flowId = `project:${FLOW_BED_ROOT}:build`;
    await change(flowId);
    await loseWorktreeOf(TASK_ID);
    await change(flowId, SECOND_TASK_ID);

    expect((await listedWorktrees()).get(TASK_ID)?.failure).toBe("never-made");
    await expect(
      bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID })),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toEqual([]);
  });

  it("starts nothing for a flow no repo holds", async () => {
    await expect(change("personal::build")).rejects.toThrow(
      FlowNotFoundException,
    );
    expect(await bed.worktreeRows.getById(TASK_ID)).toBeNull();
  });
});
