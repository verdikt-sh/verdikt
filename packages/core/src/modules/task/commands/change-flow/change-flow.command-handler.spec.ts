import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentWithoutCommandException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FLOW_FORMAT } from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ChangeFlowCommand } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  flowChangesOf,
  flowConversationsOf,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECOND_TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000002";
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const BUILD = "steps:\n  - run: ./scripts/build.sh\n";

interface ChangeOptions {
  id?: string;
  agent?: string | null;
}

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

  function change(
    flowId: string,
    { id = TASK_ID, agent = null }: ChangeOptions = {},
  ) {
    return bed.commands.execute(
      new ChangeFlowCommand({
        id,
        flowId,
        request: "Run the tests\nbefore the build",
        session: { ...firstSessionOf(id), agent },
      }),
    );
  }

  it("is written by the agent it names, when a session of that agent runs the command", async () => {
    const task = await change(`project:${FLOW_BED_ROOT}:build`, {
      agent: "grok",
    });

    expect(task.sessions).toMatchObject([{ agent: "grok" }]);
  });

  it("starts nothing with an agent whose session cannot run the command", async () => {
    const agents = bed.module.get(AgentProviderService);
    const grok = agents.get("grok");
    vi.spyOn(agents, "get").mockReturnValue({
      ...grok,
      sessions:
        grok.sessions === null
          ? null
          : { ...grok.sessions, runsCommand: false },
    });

    await expect(
      change(`project:${FLOW_BED_ROOT}:build`, { agent: "grok" }),
    ).rejects.toBeInstanceOf(AgentWithoutCommandException);
    await expect(flowConversationsOf(bed)).resolves.toEqual([]);
  });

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
        `Its file is .verdikt/flows/build.yaml, at ${FLOW_BED_ROOT}/.verdikt/flows/build.yaml.`,
        "The scripts it runs: scripts/build.sh.",
        `You are in ${FLOW_BED_ROOT}, on the branch ada/tidy: the user's own checkout.`,
      ].join("\n"),
    );
  });

  it("gives the session the whole format, the skills a step can name, and the check to run until it passes", async () => {
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);

    await change(`project:${FLOW_BED_ROOT}:build`);

    const prompt = await bed.module.get(SessionService).firstPromptOf(TASK_ID);
    expect(prompt).toContain(FLOW_FORMAT);
    expect(prompt).toContain("Skills a step can name here: research.");
    expect(prompt).toContain('Run `"$VERDIKT_COMMAND" flow check build`.');
  });

  it("keeps the request as a flow conversation, out of the tasks, with the flow as it was", async () => {
    const flowId = `project:${FLOW_BED_ROOT}:build`;

    const { flowId: answered } = await change(flowId);

    expect(answered).toBe(flowId);
    await expect(taskTitles(bed)).resolves.toEqual([]);
    await expect(flowConversationsOf(bed)).resolves.toEqual([
      {
        task: expect.objectContaining({ id: TASK_ID, orgId: null }),
        sessionId: firstSessionOf(TASK_ID).id,
        flowId,
        flowName: "build",
        level: "project",
        path: ".verdikt/flows/build.yaml",
        request: "Run the tests\nbefore the build",
        purpose: "change",
        written: true,
        startedAt: expect.any(Date),
      },
    ]);
    const changes = await flowChangesOf(bed, { id: flowId, taskId: TASK_ID });
    expect(changes?.sinceRequest?.count).toEqual({
      added: 0,
      changed: 0,
      removed: 0,
      linksChanged: 0,
    });
  });

  it("keeps every conversation of a flow, the newest first", async () => {
    const flowId = `project:${FLOW_BED_ROOT}:build`;
    await change(flowId);
    await change(flowId, { id: SECOND_TASK_ID });

    expect((await flowConversationsOf(bed)).map(({ task }) => task.id)).toEqual(
      [SECOND_TASK_ID, TASK_ID],
    );
  });

  it("changes a personal flow from the folder every repository shares, tied to no repository", async () => {
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "triage", text: "steps: []\n" },
    ]);

    const task = await change("personal::triage");

    expect(task).toMatchObject({
      repoName: "Personal",
      worktree: { kind: "checkout", path: `${FAKE_HOME}/.verdikt` },
    });
    expect((await bed.worktreeRows.getById(TASK_ID))?.repoId).toBeNull();
    expect(
      await bed.module.get(SessionService).firstPromptOf(TASK_ID),
    ).toContain(
      `You are in ${FAKE_HOME}/.verdikt, the user's own folder, which every repository`,
    );
  });

  it("starts a second change of a flow on the same checkout, beside the first", async () => {
    const flowId = `project:${FLOW_BED_ROOT}:build`;
    await change(flowId);

    const second = await change(flowId, { id: SECOND_TASK_ID });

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

    await expect(change(flowId, { id: SECOND_TASK_ID })).rejects.toThrow(
      "full",
    );

    expect((await flowConversationsOf(bed)).map(({ task }) => task.id)).toEqual(
      [TASK_ID],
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
    return new Map(
      (await flowConversationsOf(bed)).map(({ task }) => [
        task.id,
        task.worktree,
      ]),
    );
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

  it("starts nothing for a flow that is not there", async () => {
    await expect(change("personal::build")).rejects.toThrow(
      FlowNotFoundException,
    );
    expect(await bed.worktreeRows.getById(TASK_ID)).toBeNull();
  });
});
