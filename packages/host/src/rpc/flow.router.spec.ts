import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { fakeFlowDiskOf, FAKE_HOME } from "@repo/core/test-utils/flow-testing";
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const ADDED = "0190a3c2-7b1e-7c00-9000-000000000002";
const ROOT = "/code/platform";
const SHIP_TEXT =
  "description: Research then implement\nsteps:\n  - skill: research\n  - skill: implement\n";
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;

describe("the flow routes", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;
  let repoId: string;

  beforeEach(async () => {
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
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      insights: app.get(InsightsService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      problemReports: app.get(ProblemReportService),
      claudeAccounts: app.get(ClaudeAccountService),
    });
    channel.port1.start();
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
    const tasks = fakeTaskCreationOf(app);
    tasks.git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
    tasks.picker.answer(ROOT);
    repoId = (await client.repo.add())?.id ?? "";
    fakeSkillDiskOf(app).put(`${ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: SHIP_TEXT,
      },
    ]);
    fakeFlowDiskOf(app).put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "solo", text: "steps:\n  - skill: deploy\n" },
    ]);
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("lists the project and personal flows of a repo, launchable or not", async () => {
    await expect(client.flow.list({ repoId })).resolves.toEqual({
      flows: [
        {
          id: `project:${ROOT}:ship`,
          token: "/ship",
          name: "ship",
          description: "Research then implement",
          level: "project",
          repoPath: ROOT,
          stepCount: 2,
          launchable: true,
          problem: null,
          draft: false,
        },
        {
          id: "personal::solo",
          token: "/solo",
          name: "solo",
          description: null,
          level: "personal",
          repoPath: null,
          stepCount: 1,
          launchable: false,
          problem: "Step 1 calls /deploy, a skill this repo does not have.",
          draft: false,
        },
      ],
    });
  });

  it("runs a flow a new task names, streams each change of its run, and starts the next step in a new session of the task on Next step", async () => {
    const controller = new AbortController();
    const stream = await client.flow.watchRuns(undefined, {
      signal: controller.signal,
    });
    const changes = stream[Symbol.asyncIterator]();

    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/ship add a button",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });

    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: SESSION, stepStartWaiting: false },
    });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toEqual({
      flowName: "ship",
      steps: [
        {
          skill: "research",
          args: null,
          prompt: "/research add a button",
          transition: "waits",
        },
        {
          skill: "implement",
          args: null,
          prompt: "/implement add a button",
          transition: "waits",
        },
      ],
      stepIndex: 0,
      done: false,
      nextSessionId: null,
    });
    const ended = await client.flow.next({ sessionId: SESSION, fromStep: 0 });
    expect(ended).toEqual(
      expect.objectContaining({
        stepIndex: 0,
        nextSessionId: expect.any(String),
      }),
    );
    const nextId = ended.nextSessionId ?? "";
    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: SESSION, stepStartWaiting: false },
    });
    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: nextId, stepStartWaiting: true },
    });
    await expect(client.flow.run({ sessionId: nextId })).resolves.toEqual(
      expect.objectContaining({
        stepIndex: 1,
        done: true,
        nextSessionId: null,
      }),
    );
    const [task] = (await client.task.list()).tasks;
    expect(task?.sessions.map(({ id }) => id).toSorted()).toEqual(
      [SESSION, nextId].toSorted(),
    );
    controller.abort();
  });

  it("adds a session that runs a flow when session.create names one", async () => {
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "Fix the login",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    await vi.waitFor(async () => {
      const [task] = (await client.task.list()).tasks;
      expect(task?.worktree.status).toBe("ready");
    });

    const added = await client.session.create({
      id: ADDED,
      taskId: TASK,
      prompt: "/ship the logout",
      ...CHOICES,
    });

    expect(added.title).toBe("/research the logout");
    await vi.waitFor(async () => {
      await expect(client.flow.run({ sessionId: ADDED })).resolves.toEqual(
        expect.objectContaining({ flowName: "ship", stepIndex: 0 }),
      );
    });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toBeNull();
  });

  it("groups the flows by place, with the chain of skills of each", async () => {
    await expect(client.flow.groups()).resolves.toEqual({
      groups: [
        expect.objectContaining({
          kind: "project",
          repoPath: ROOT,
          label: "platform",
          path: ".verdikt/flows/",
          flows: [
            expect.objectContaining({
              id: `project:${ROOT}:ship`,
              chain: ["research", "implement"],
            }),
          ],
        }),
        expect.objectContaining({
          kind: "personal",
          repoPath: null,
          label: "Personal",
          path: "~/.verdikt/flows/",
          flows: [
            expect.objectContaining({
              id: "personal::solo",
              chain: ["deploy"],
            }),
          ],
        }),
      ],
    });
  });

  it("reads a flow, its edit address on GitHub when its repo is cloned from there, and opens its file in the default editor", async () => {
    await expect(client.flow.get({ id: "personal::solo" })).resolves.toEqual(
      expect.objectContaining({
        id: "personal::solo",
        editUrl: null,
        path: "~/.verdikt/flows/solo.yaml",
        defaults: { model: null, effort: null, permissions: null },
        steps: [
          {
            skill: "deploy",
            args: null,
            description: null,
            transition: "waits",
            model: null,
            effort: null,
            problem: "Step 1 calls /deploy, a skill this repo does not have.",
          },
        ],
      }),
    );
    fakeTaskCreationOf(app).git.addRepository({
      root: ROOT,
      userName: "Ada Lovelace",
      originUrl: "git@github.com:northwind/platform.git",
      originHead: "origin/main",
    });
    fakeTaskCreationOf(app).git.commitBase({
      root: ROOT,
      commit: "a1b2c3d4e5f60718",
      tree: {
        ".verdikt/flows/ship.yaml": SHIP_TEXT,
        ".claude/skills/research/SKILL.md": "",
        ".claude/skills/implement/SKILL.md": "",
      },
    });
    await expect(
      client.flow.get({ id: `project:${ROOT}:ship` }),
    ).resolves.toEqual(
      expect.objectContaining({
        draft: false,
        launchable: true,
        source: {
          kind: "base",
          ref: "origin/main",
          commit: "a1b2c3d4e5f60718",
        },
        editUrl:
          "https://github.com/northwind/platform/blob/main/.verdikt/flows/ship.yaml",
      }),
    );

    await expect(client.flow.open({ id: "personal::solo" })).resolves.toEqual({
      name: "Finder",
      shown: "~/.verdikt/flows/solo.yaml",
    });
    expect(fakeOpenInOf(app).launcher.plans).toEqual([
      expect.objectContaining({
        args: [`${FAKE_HOME}/.verdikt/flows/solo.yaml`],
      }),
    ]);
  });

  it("asks for a fetch of the organisation plugin and answers at once", async () => {
    await expect(client.organisationPlugin.refresh()).resolves.toBeNull();
  });

  it("refuses to open a flow the catalog does not know", async () => {
    await expect(
      client.flow.open({ id: "personal::gone" }),
    ).rejects.toMatchObject({ code: "FLOW.NOT_FOUND" });
  });
});
