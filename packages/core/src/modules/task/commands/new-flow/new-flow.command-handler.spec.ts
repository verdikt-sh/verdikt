import {
  FlowFolderNotMadeException,
  FlowNameRefusedException,
  FlowNameTakenException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { NewFlowCommand } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  flowConversationsOf,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const BUILD = "steps:\n  - run: ./scripts/build.sh\n";

describe("NewFlowCommand", () => {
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

  function ask({
    level = "project",
    name = "release",
    from = null,
  }: {
    level?: "project" | "personal";
    name?: string;
    from?: string | null;
  } = {}) {
    return bed.commands.execute(
      new NewFlowCommand({
        id: TASK_ID,
        repoId: level === "personal" ? null : bed.repoId,
        level,
        name,
        from,
        request: "Tag the release\nthen publish the notes",
        session: firstSessionOf(TASK_ID),
      }),
    );
  }

  function firstPrompt() {
    return bed.module.get(SessionService).firstPromptOf(TASK_ID);
  }

  it("starts a task on the repo's own checkout, whose session is asked to write the flow where Verdikt reads it", async () => {
    const task = await ask();

    expect(task.flowId).toBe(`project:${FLOW_BED_ROOT}:release`);
    expect(task.title).toBe("New /release: Tag the release");
    expect(task.worktree).toMatchObject({
      status: "ready",
      path: FLOW_BED_ROOT,
    });
    expect((await bed.worktreeRows.getById(TASK_ID))?.kind).toBe("checkout");
    expect(await firstPrompt()).toContain(
      [
        "You are writing a new Verdikt flow, /release. The user asked:",
        "",
        "> Tag the release",
        "> then publish the notes",
        "",
        `Write it in .verdikt/flows/release.yaml, at ${FLOW_BED_ROOT}/.verdikt/flows/release.yaml.`,
        `You are in ${FLOW_BED_ROOT}, on the branch ada/tidy: the user's own checkout.`,
      ].join("\n"),
    );
    await expect(flowConversationsOf(bed)).resolves.toMatchObject([
      {
        flowId: task.flowId,
        flowName: "release",
        path: ".verdikt/flows/release.yaml",
        request: "Tag the release\nthen publish the notes",
        purpose: "new",
        written: false,
        task: { id: TASK_ID },
      },
    ]);
  });

  it("asks for a personal flow with no repository, in the home folder it makes, from a copy of a flow and the scripts it runs", async () => {
    await ask({
      level: "personal",
      from: `project:${FLOW_BED_ROOT}:build`,
    });

    const prompt = await firstPrompt();
    expect([...bed.flowDisk.madeFolders]).toEqual([`${FAKE_HOME}/.verdikt`]);
    expect(prompt).toContain(
      `Write it in ~/.verdikt/flows/release.yaml, at ${FAKE_HOME}/.verdikt/flows/release.yaml.`,
    );
    expect(prompt).toContain(
      [
        `Start from a copy of the flow .verdikt/flows/build.yaml (${FLOW_BED_ROOT}/.verdikt/flows/build.yaml).`,
        `Copy the scripts it runs too, from ${FLOW_BED_ROOT}: scripts/build.sh.`,
      ].join("\n"),
    );
  });

  it("records no new flow when its task cannot start", async () => {
    vi.spyOn(bed.worktreeRows, "save").mockRejectedValue(new Error("full"));

    await expect(ask()).rejects.toThrow("full");

    await expect(flowConversationsOf(bed)).resolves.toEqual([]);
  });

  it("starts nothing for a personal flow whose folder cannot be made", async () => {
    vi.spyOn(bed.flowDisk, "makeFolder").mockResolvedValue(false);

    await expect(ask({ level: "personal" })).rejects.toBeInstanceOf(
      FlowFolderNotMadeException,
    );

    await expect(flowConversationsOf(bed)).resolves.toEqual([]);
  });

  it("tries a new flow left without a worktree again in the folder it is written in", async () => {
    await ask({ level: "personal" });
    const row = await bed.worktreeRows.getById(TASK_ID);
    if (row === null) {
      throw new Error("the checkout was not written down");
    }
    await bed.worktreeRows.delete(row);

    await bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID }));

    expect(await bed.worktreeRows.getById(TASK_ID)).toMatchObject({
      kind: "checkout",
      repoId: null,
      path: `${FAKE_HOME}/.verdikt`,
    });
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toEqual([]);
  });

  it("starts nothing for a name a flow already has at that place, or one a file cannot carry", async () => {
    await expect(ask({ name: "build" })).rejects.toThrow(
      FlowNameTakenException,
    );
    await expect(ask({ name: "two words" })).rejects.toThrow(
      FlowNameRefusedException,
    );
    expect(await bed.worktreeRows.getById(TASK_ID)).toBeNull();
  });
});
