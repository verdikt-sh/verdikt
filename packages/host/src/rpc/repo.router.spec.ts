import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient, ORPCError, safe } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import {
  fakeSkillDiskOf,
  IN_MEMORY_HOME as SKILL_HOME,
} from "@repo/core/test-utils/skill-testing";
import {
  type FakeTaskCreation,
  fakeTaskCreationOf,
} from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { isExceptionCode } from "@repo/sdk/exception-codes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;

function asError(value: unknown): ORPCError<string, unknown> {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value;
}

async function start(): Promise<void> {
  app = await NestFactory.createApplicationContext(
    HostModule.forRoot({
      env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
      run: null,
      cipher: SILENT_KEYCHAIN,
      testServerFile: null,
    }),
    { logger: false },
  );
  app.get(SystemService).markReady();
  channel = new MessageChannel();
  const server = new HostRpcServer(hostRouter, () => undefined);
  server.connect(channel.port2, {
    queryBus: app.get(QueryBus),
    commandBus: app.get(CommandBus),
    scripts: app.get(ScriptService),
    sessions: app.get(SessionService),
    commandQuestions: app.get(CommandQuestionService),
    questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
    commandWrites: new CommandWrites(),
    documents: app.get(DocumentService),
    archives: app.get(ArchiveService),
    sync: app.get(SyncService),
    insights: app.get(InsightsService),
    labels: app.get(LabelService),
    costs: app.get(CostService),
    team: app.get(TeamService),
    flows: app.get(FlowService),
    tools: app.get(ToolService),
    problemReports: app.get(ProblemReportService),
    agentAccounts: app.get(AgentAccountService),
    automations: app.get(AutomationService),
  });
  const link = new RPCLink({ port: channel.port1 });
  channel.port1.start();
  client = createORPCClient(link);
}

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("the repos and the real tasks over the host router", () => {
  const ROOT = "/code/platform";
  const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
  const SESSION = {
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  } as const;
  let fakes: FakeTaskCreation;

  beforeEach(async () => {
    await start();
    fakes = fakeTaskCreationOf(app);
    fakes.git.addRepository({
      root: ROOT,
      folders: [`${ROOT}/src`],
      userName: "Ada Lovelace",
    });
  });

  it("lists no repo and no task at first", async () => {
    await expect(client.repo.list()).resolves.toEqual({ repos: [] });
    await expect(client.task.list()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("adds the repo of the folder picked, and lists it afterwards", async () => {
    fakes.picker.answer(`${ROOT}/src`);

    const added = await client.repo.add();

    expect(added).toEqual({
      id: expect.any(String),
      name: "platform",
      firstName: "ada",
      root: ROOT,
      startBranch: null,
    });
    await expect(client.repo.list()).resolves.toEqual({ repos: [added] });
  });

  it("lists the branches of a repo, and starts its tasks from the one chosen", async () => {
    const ref = "refs/remotes/origin/feat/login";
    fakes.git.addRepository({
      root: ROOT,
      userName: "Ada Lovelace",
      remotes: { origin: ["main", "feat/login"] },
    });
    fakes.picker.answer(ROOT);
    const repoId = (await client.repo.add())?.id ?? "";

    const { branches } = await client.repo.branches({ repoId });
    await client.repo.startFrom({ repoId, ref });

    expect(branches.map(({ name, isDefault }) => [name, isDefault])).toEqual([
      ["origin/main", true],
      ["origin/feat/login", false],
      ["main", false],
    ]);
    const { repos } = await client.repo.list();
    expect(repos[0]?.startBranch).toEqual({ ref, name: "origin/feat/login" });
  });

  it("refuses a branch that is gone with a code the sdk knows, and what is no branch at all", async () => {
    fakes.picker.answer(ROOT);
    const repoId = (await client.repo.add())?.id ?? "";

    const gone = await safe(
      client.repo.startFrom({ repoId, ref: "refs/heads/gone" }),
    );
    expect(asError(gone.error).code).toBe("REPO.BRANCH_GONE");
    expect(isExceptionCode("REPO.BRANCH_GONE")).toBe(true);

    for (const ref of ["main", "refs/heads/../../config", "refs/heads/a..b"]) {
      const { error } = await safe(client.repo.startFrom({ repoId, ref }));
      expect(asError(error).code).toBe("BAD_REQUEST");
    }
  });

  it("fetches a repo ahead of its next task, and refuses what is no branch or no repo", async () => {
    fakes.git.addRepository({ root: ROOT, remotes: { origin: ["main"] } });
    fakes.picker.answer(ROOT);
    const repoId = (await client.repo.add())?.id ?? "";

    await expect(client.repo.fetchAhead({ repoId })).resolves.toBeNull();

    await vi.waitFor(() => {
      expect(fakes.git.fetchesOf(ROOT)).toBe(1);
    });
    const { error } = await safe(
      client.repo.fetchAhead({ repoId, startRef: "--upload-pack=x" }),
    );
    expect(asError(error).code).toBe("BAD_REQUEST");
    const unknown = await safe(client.repo.fetchAhead({ repoId: TASK_ID }));
    expect(asError(unknown.error).code).toBe("REPO.GONE");
  });

  it("adds nothing when the pick is cancelled", async () => {
    await expect(client.repo.add()).resolves.toBeNull();
  });

  it("refuses a folder that is not a repository with a code the sdk knows", async () => {
    fakes.picker.answer("/code/notes");

    const { error } = await safe(client.repo.add());

    const { code } = asError(error);
    expect(code).toBe("REPO.NOT_A_REPOSITORY");
    expect(isExceptionCode(code)).toBe(true);
  });

  it("takes no folder from the window, which has the picker", async () => {
    const { error } = await safe(client.repo.addFolder({ path: ROOT }));

    expect(asError(error).code).toBe("FORBIDDEN");
    await expect(client.repo.list()).resolves.toEqual({ repos: [] });
  });

  it("creates a task in a repo, with its worktree, and lists it first", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();

    const { flowStep, ...task } = await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "  Fix the login\nIt fails on Safari.",
      repoId: repo?.id ?? "",
      session: SESSION,
    });

    expect(flowStep).toBeNull();
    expect(task).toEqual({
      id: TASK_ID,
      title: "Fix the login",
      pinned: false,
      pickedUp: null,
      orgId: null,
      sessions: [
        {
          id: SESSION.id,
          title: "Fix the login",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: expect.any(String),
          conversationMissing: false,
          agent: "claude",
        },
      ],
      repoName: "platform",
      branch: "ada/fix-the-login",
      worktree: {
        kind: "worktree",
        status: "ready",
        path: "/fake/home/Verdikt/worktrees/platform/fix-the-login",
        failure: null,
      },
      state: "on",
    });
    await expect(client.task.list()).resolves.toEqual({
      tasks: [task],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("renames a task in a repo, by the rule of a task's title, and keeps its branch", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();
    const { flowStep: _flowStep, ...task } = await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: SESSION,
    });

    await expect(
      client.task.rename({
        taskId: TASK_ID,
        title: "Fix the login on Safari\nand Firefox",
      }),
    ).resolves.toBeNull();

    await expect(client.task.list()).resolves.toEqual({
      tasks: [{ ...task, title: "Fix the login on Safari" }],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("pins a task in a repo, lists it pinned, then unpins it, and refuses a task it does not have", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();
    const { flowStep: _flowStep, ...task } = await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: SESSION,
    });

    await expect(client.task.pin({ taskId: TASK_ID })).resolves.toBeNull();
    await expect(client.task.list()).resolves.toEqual({
      tasks: [{ ...task, pinned: true }],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    await expect(client.task.unpin({ taskId: TASK_ID })).resolves.toBeNull();
    await expect(client.task.list()).resolves.toEqual({
      tasks: [task],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    const unknown = await safe(
      client.task.pin({ taskId: "0190a3c2-7b1e-7c00-8000-0000000000ff" }),
    );
    expect(asError(unknown.error).code).toBe("GENERIC.ARGUMENT_INVALID");
  });

  it("turns a task in a repo off with its sessions, lists them off, then turns the task on again and leaves its sessions off", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();
    const { flowStep: _flowStep, ...task } = await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: SESSION,
    });

    await expect(
      client.task.turn({ taskId: TASK_ID, state: "off" }),
    ).resolves.toBeNull();
    const sessionsOff = task.sessions.map((session) => ({
      ...session,
      state: "off",
    }));
    await expect(client.task.list()).resolves.toEqual({
      tasks: [{ ...task, state: "off", sessions: sessionsOff }],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    await expect(
      client.task.turn({ taskId: TASK_ID, state: "on" }),
    ).resolves.toBeNull();
    await expect(client.task.list()).resolves.toEqual({
      tasks: [{ ...task, sessions: sessionsOff }],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("keeps a task whose worktree failed, with the reason", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();
    fakes.git.removeRepository(ROOT);

    const { flowStep: _flowStep, ...task } = await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      repoId: repo?.id ?? "",
      session: SESSION,
    });

    expect(task.worktree).toEqual({
      kind: "worktree",
      status: "failed",
      path: null,
      failure: "repo-missing",
    });
  });

  it("refuses a task id that is not a UUIDv7, a blank prompt, and a repo that is gone", async () => {
    const notV7 = await safe(
      client.task.create({
        orgId: null,
        id: "00000000-0000-4000-8000-000000000001",
        prompt: "Fix",
        repoId: TASK_ID,
        session: SESSION,
      }),
    );
    const blank = await safe(
      client.task.create({
        orgId: null,
        id: TASK_ID,
        prompt: "  \n ",
        repoId: TASK_ID,
        session: SESSION,
      }),
    );
    const gone = await safe(
      client.task.create({
        orgId: null,
        id: TASK_ID,
        prompt: "Fix",
        repoId: TASK_ID,
        session: SESSION,
      }),
    );

    expect(asError(notV7.error).code).toBe("BAD_REQUEST");
    expect(asError(blank.error).code).toBe("BAD_REQUEST");
    expect(asError(gone.error).code).toBe("REPO.GONE");
    await expect(client.task.list()).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("lists the documents of a task, the most recently written first, its initial prompt among them", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();
    await client.task.create({
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login\nIt fails on Safari.",
      repoId: repo?.id ?? "",
      session: SESSION,
    });
    const folder =
      "/fake/home/Verdikt/worktrees/platform/fix-the-login/.verdikt/tasks/fix-the-login";
    fakes.disk.writeFile({
      path: `${folder}/plan.md`,
      content: "# Plan\n\nReproduce on Safari first.",
      at: new Date("2099-01-01T00:00:00.000Z"),
    });
    fakes.disk.writeFile({
      path: `${folder}/notes.html`,
      content: "<title>Notes</title><p>Cookies</p>",
      at: new Date("2098-01-01T00:00:00.000Z"),
    });

    const { documents } = await client.document.list({ taskId: TASK_ID });

    expect(documents).toEqual([
      {
        name: "plan.md",
        path: ".verdikt/tasks/fix-the-login/plan.md",
        kind: "markdown",
        title: "Plan",
        excerpt: "Reproduce on Safari first.",
        modifiedAt: "2099-01-01T00:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
      {
        name: "notes.html",
        path: ".verdikt/tasks/fix-the-login/notes.html",
        kind: "html",
        title: "Notes",
        excerpt: "Cookies",
        modifiedAt: "2098-01-01T00:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
      {
        name: "task.md",
        path: ".verdikt/tasks/fix-the-login/task.md",
        kind: "markdown",
        title: "Fix the login",
        excerpt: "It fails on Safari.",
        modifiedAt: expect.any(String),
        initialPrompt: true,
        fingerprint: null,
      },
    ]);
  });

  it("lists no document for a task it does not know, and refuses an id that is not one", async () => {
    await expect(client.document.list({ taskId: TASK_ID })).resolves.toEqual({
      documents: [],
      variantDocuments: [],
    });

    const malformed = await safe(
      client.document.list({ taskId: "not-a-task" }),
    );

    expect(asError(malformed.error).code).toBe("BAD_REQUEST");
  });

  it("lists the skills of a repo it added, and those of the user's Claude Code folder", async () => {
    fakes.picker.answer(ROOT);
    const repo = await client.repo.add();
    const disk = fakeSkillDiskOf(app);
    disk.put(`${ROOT}/.claude/skills`, [
      { folder: "tdd", text: "---\ndescription: Red, then green.\n---\n" },
    ]);
    disk.put(`${SKILL_HOME}/.claude/skills`, [
      { folder: "create-plan", text: "Write a plan.\n" },
    ]);

    await expect(
      client.skill.list({ repoId: repo?.id ?? "", agent: "claude" }),
    ).resolves.toEqual({
      skills: [
        { name: "tdd", description: "Red, then green.", level: "project" },
        {
          name: "create-plan",
          description: "Write a plan.",
          level: "personal",
        },
      ],
      outranked: [],
      folders: {
        project: [".claude/skills"],
        personal: ["~/.claude/skills"],
      },
    });
  });

  it("refuses the skills of a repo that is gone with a code the sdk knows", async () => {
    const { error } = await safe(
      client.skill.list({ repoId: TASK_ID, agent: "claude" }),
    );

    expect(asError(error).code).toBe("REPO.GONE");
  });
});
