import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ChangeFlowCommand } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
  flowChangesOf,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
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

  function change(flowId: string) {
    return bed.commands.execute(
      new ChangeFlowCommand({
        id: TASK_ID,
        orgId: null,
        flowId,
        request: "Run the tests\nbefore the build",
        session: firstSessionOf(TASK_ID),
      }),
    );
  }

  it("starts a task on the repo's own checkout and branch, whose session is given the flow, its scripts and the request", async () => {
    const task = await change(`project:${FLOW_BED_ROOT}:build`);

    expect(task.title).toBe("Change /build: Run the tests");
    expect(task.worktree).toMatchObject({
      status: "ready",
      path: FLOW_BED_ROOT,
    });
    expect(task.branch).toBe("ada/tidy");
    expect((await bed.worktreeRows.getById(TASK_ID))?.kind).toBe("checkout");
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

  it("starts nothing for a flow no repo holds", async () => {
    await expect(change("personal::build")).rejects.toThrow(
      FlowNotFoundException,
    );
    expect(await bed.worktreeRows.getById(TASK_ID)).toBeNull();
  });
});
