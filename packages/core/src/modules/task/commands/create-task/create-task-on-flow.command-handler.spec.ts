import { FlowService } from "@repo/core/modules/flow/flow.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  addFlowSession,
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  chooseStartBranch,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECRET = "s3cret-value";
const NEXT = "refs/remotes/origin/next";

const SHIP = [
  "title: Inputs for ${{ inputs.name }}",
  "inputs:",
  "  name: { type: text, required: true }",
  "  note: { type: text }",
  "  code: { type: text, secret: true }",
  "steps:",
  "  - skill: ship",
  "    id: send",
  "",
].join("\n");

const NOTE = [
  "# Inputs for Zoé",
  "",
  "/ship Zoé",
  "",
  "Started from `origin/next`.",
  "",
  "## Inputs",
  "",
  "| Input | Value |",
  "| --- | --- |",
  "| name | Zoé |",
  "| code | •••• |",
  "",
  "## Steps",
  "",
  "1. **send** · skill · `/ship`",
  "",
].join("\n");

describe("CreateTaskCommand, for a flow with a worktree of its own", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      branches: ["main"],
      remotes: { origin: ["main", "next"] },
      current: "main",
    });
    bed.git.commitBranch({
      root: FLOW_BED_ROOT,
      ref: NEXT,
      commit: "a".repeat(40),
      tree: {
        ".claude/skills/ship/SKILL.md": "",
        ".verdikt/flows/ship.yaml": SHIP,
      },
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function launch(
    prompt = "/ship",
    inputs: Record<string, string> | null = { name: "Zoé", code: SECRET },
  ) {
    return bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: NEXT,
        inputs,
        from: "local",
        orgId: null,
        id: TASK_ID,
        prompt,
        repoId: bed.repoId,
        session: firstSessionOf(TASK_ID),
      }),
    );
  }

  function taskFiles(): string[] {
    return [...bed.disk.files]
      .filter(([path]) => path.endsWith("/task.md"))
      .map(([, content]) => content);
  }

  async function loseRow(): Promise<void> {
    const row = await bed.worktreeRows.getById(TASK_ID);
    if (row === null) {
      throw new Error("no worktree was kept");
    }
    await bed.worktreeRows.delete(row);
  }

  it("tells the launch in task.md, without the empty input nor the secret", async () => {
    await launch();

    expect(taskFiles()).toEqual([NOTE]);
  });

  it("writes the same task.md when the worktree is made again after a failure, whatever the task is called since", async () => {
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
    await launch();
    expect(taskFiles()).toEqual([]);
    await bed.commands.execute(
      new RenameTaskCommand({ taskId: TASK_ID, title: "Another name" }),
    );

    await bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID }));

    expect(taskFiles()).toEqual([NOTE]);
  });

  it("writes the same task.md for a worktree the app stopped before writing down", async () => {
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
    await launch();
    await loseRow();
    bed.module.get(WorktreeService).cutBeforeMaking(TASK_ID);
    await chooseStartBranch(bed, { repoId: bed.repoId, ref: NEXT });

    await bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID }));

    expect(taskFiles()).toEqual([NOTE]);
  });

  it("puts back the same task.md in a worktree made again, once it is gone", async () => {
    await launch();
    bed.disk.files.clear();

    const written = await bed.module
      .get(WorktreeService)
      .restoreTaskFile({ taskId: TASK_ID, prompt: null });

    expect(written).toBe(true);
    expect(taskFiles()).toEqual([NOTE]);
  });

  it("keeps the prompt in the task.md of a task started without a flow, though one ran in it since", async () => {
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
    await launch("Fix the login", null);
    bed.clock.advance(1000);
    await addFlowSession(bed, {
      ...firstSessionOf(TASK_ID),
      id: "0190a3c2-7b1e-7c00-8000-0000000000a2",
      taskId: TASK_ID,
      prompt: "/ship Zoé",
      from: "local",
    });
    expect(await bed.module.get(FlowService).taskRuns([TASK_ID])).toHaveLength(
      1,
    );

    await bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID }));

    expect(taskFiles()).toEqual(["Fix the login"]);
  });
});
