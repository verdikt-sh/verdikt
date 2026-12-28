import { ofType } from "@nestjs/cqrs";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("CreateTaskCommand, for a flow that says task: false", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      branches: ["main"],
      current: "ada/tidy",
    });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "tidy", text: "" },
      { folder: "ship", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "tidy", text: "task: false\nsteps:\n  - skill: tidy\n" },
      { name: "ship", text: "steps:\n  - skill: ship\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function launch(prompt: string) {
    return bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: null,
        inputs: null,
        from: "local",
        orgId: null,
        id: TASK_ID,
        prompt,
        repoId: bed.repoId,
        session: firstSessionOf(TASK_ID),
      }),
    );
  }

  it("starts the task in the repo's own checkout, on the branch it is on, and makes no worktree and no branch", async () => {
    const ready: WorktreeReadyEvent[] = [];
    bed.events.pipe(ofType(WorktreeReadyEvent)).subscribe((event) => {
      ready.push(event);
    });

    const task = await launch("/tidy the readme");

    expect(task).toMatchObject({
      branch: "ada/tidy",
      worktree: { kind: "checkout", status: "ready", path: FLOW_BED_ROOT },
    });
    expect(task.sessions).toHaveLength(1);
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toEqual([]);
    expect(ready).toEqual([]);
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    expect(tasks.map(({ id }) => id)).toEqual([TASK_ID]);
  });

  it("still makes a worktree for a flow that says nothing", async () => {
    const task = await launch("/ship it");

    expect(task.worktree.kind).toBe("worktree");
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toHaveLength(1);
  });
});
