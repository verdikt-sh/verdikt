import { MessageChannel } from "node:worker_threads";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import type { ContractRouterClient } from "@orpc/contract";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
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
import { fakeFlowDiskOf, FAKE_HOME } from "@repo/core/test-utils/flow-testing";
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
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
const CHECK = "#!/bin/sh\nexit 0\n";
const CHECKED_TEXT =
  "steps:\n  - run: ./scripts/check.sh\n  - skill: implement\n";
const ASKED_TEXT = [
  "version: 2",
  "steps:",
  "  - id: scope",
  "    ask: Which scope?",
  "    fields:",
  "      note: { type: text }",
  "    next:",
  "      go: implement",
  "      stop: end",
  "  - skill: implement",
  "    confirm: true",
  "",
].join("\n");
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
      commandQuestions: app.get(CommandQuestionService),
      questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
      commandWrites: new CommandWrites(),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      automations: app.get(AutomationService),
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

  it("tells whether launch.sh is at the branch a task would start from, and refuses a branch that is gone", async () => {
    const { git } = fakeTaskCreationOf(app);
    git.addRepository({ root: ROOT, remotes: { origin: ["main", "release"] } });
    git.commitBase({ root: ROOT, commit: "a".repeat(40), tree: {} });
    git.commitBranch({
      root: ROOT,
      ref: "refs/remotes/origin/release",
      commit: "b".repeat(40),
      tree: { ".verdikt/launch.sh": CHECK },
    });

    await expect(client.flow.findLaunchScript({ repoId })).resolves.toEqual({
      found: false,
    });
    await expect(
      client.flow.findLaunchScript({
        repoId,
        startRef: "refs/remotes/origin/release",
      }),
    ).resolves.toEqual({ found: true });
    await expect(
      client.flow.findLaunchScript({ repoId, startRef: "refs/heads/gone" }),
    ).rejects.toMatchObject({ code: "REPO.BRANCH_GONE" });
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
          launchAsk: "text",
          inputs: [],
          onCheckout: false,
          launchable: true,
          problem: null,
          local: null,
          deletedLocally: false,
          labels: [],
        },
        {
          id: "personal::solo",
          token: "/solo",
          name: "solo",
          description: null,
          level: "personal",
          repoPath: null,
          stepCount: 1,
          launchAsk: "text",
          inputs: [],
          onCheckout: false,
          launchable: false,
          problem:
            "Line 2: step 1 calls /deploy, a skill this repo does not have.",
          local: null,
          deletedLocally: false,
          labels: [],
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
      value: { sessionId: SESSION },
    });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toEqual({
      runId: expect.any(String),
      status: "running",
      flowName: "ship",
      source: { kind: "working-tree" },
      steps: [
        {
          kind: "skill",
          id: "research",
          skill: "research",
          version: {
            skill: "research",
            level: "project",
            digest: expect.any(String),
          },
          args: null,
          prompt: "/research add a button",
          transition: "waits",
          status: "running",
          round: 0,
        },
        {
          kind: "skill",
          id: "implement",
          skill: "implement",
          version: {
            skill: "implement",
            level: "project",
            digest: expect.any(String),
          },
          args: null,
          prompt: "/implement add a button",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 0,
      stepIndex: 0,
      round: 0,
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      done: false,
      upcoming: 1,
      next: null,
      missing: [],
      answer: null,
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });
    const ended = await client.flow.next({ sessionId: SESSION, fromStep: 0 });
    expect(ended).toEqual(
      expect.objectContaining({
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 0,
        next: { kind: "session", sessionId: expect.any(String) },
      }),
    );
    const nextId = ended.next?.kind === "session" ? ended.next.sessionId : "";
    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: SESSION },
    });
    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: nextId },
    });
    await expect(client.flow.run({ sessionId: nextId })).resolves.toEqual(
      expect.objectContaining({
        runId: ended.runId,
        stepIndex: 1,
        done: true,
        next: null,
      }),
    );
    await expect(
      client.flow.runStep({ runId: ended.runId, seq: 1 }),
    ).resolves.toEqual({
      run: expect.objectContaining({ runId: ended.runId, stepIndex: 1 }),
      seq: 1,
      taskId: TASK,
    });
    await expect(
      client.flow.runStep({ runId: "no-such-run", seq: 0 }),
    ).resolves.toBeNull();
    await expect(client.flow.taskRuns({ taskIds: [TASK] })).resolves.toEqual({
      runs: [
        {
          taskId: TASK,
          runId: ended.runId,
          flowName: "ship",
          number: 1,
          keptFrom: null,
          numbered: false,
          status: "running",
          stop: null,
          paused: false,
          stepIndex: 1,
          stepCount: 2,
          steps: [
            {
              seq: 0,
              stepId: "research",
              round: 0,
              looped: false,
              earlierSessionIds: [],
              kept: false,
              status: "success",
              target: { kind: "session", sessionId: SESSION },
              item: null,
              variants: null,
              keepFailure: null,
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              agent: "claude",
              workflow: null,
              sub: null,
            },
            {
              seq: 1,
              stepId: "implement",
              round: 0,
              looped: false,
              earlierSessionIds: [],
              kept: false,
              status: "running",
              target: { kind: "session", sessionId: nextId },
              item: null,
              variants: null,
              keepFailure: null,
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              agent: "claude",
              workflow: null,
              sub: null,
            },
          ],
          outputs: [],
          agent: "claude",
        },
      ],
    });
    await expect(
      client.flow.stepsOfRun({ runId: ended.runId }),
    ).resolves.toEqual({
      startedAt: expect.any(String),
      source: { kind: "working-tree" },
      inputs: [{ name: "arguments", value: "add a button" }],
      steps: [
        {
          id: "research",
          kind: "skill",
          does: "research",
          next: [{ answer: null, to: "implement", taken: true }],
          status: "success",
          session: "new",
          max: null,
          agent: "claude",
          stepRuns: [
            {
              seq: 0,
              stepId: "research",
              round: 0,
              looped: false,
              earlierSessionIds: [],
              attempts: [
                {
                  attempt: 0,
                  status: "success",
                  sessionId: SESSION,
                  exitCode: null,
                  signal: null,
                  failure: null,
                  startedAt: expect.any(String),
                  endedAt: expect.any(String),
                },
              ],
              kept: false,
              status: "success",
              target: { kind: "session", sessionId: SESSION },
              item: null,
              variants: null,
              keepFailure: null,
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              outputs: [],
              answer: null,
              startedAt: expect.any(String),
              endedAt: expect.any(String),
              agent: "claude",
              workflow: null,
            },
          ],
        },
        {
          id: "implement",
          kind: "skill",
          does: "implement",
          next: [{ answer: null, to: null, taken: false }],
          status: "running",
          session: "new",
          max: null,
          agent: "claude",
          stepRuns: [
            expect.objectContaining({
              seq: 1,
              target: { kind: "session", sessionId: nextId },
              endedAt: null,
            }),
          ],
        },
      ],
    });
    await expect(
      client.flow.stepsOfRun({ runId: "no-such-run" }),
    ).resolves.toBeNull();
    await expect(
      client.flow.workflowPhases({ runId: ended.runId, seq: 0 }),
    ).resolves.toEqual({ phases: [] });
    await expect(
      client.flow.enterOutput({
        runId: ended.runId,
        seq: 1,
        key: "pr_url",
        value: "https://github.com/acme/platform/pull/7",
      }),
    ).resolves.toEqual({ handled: false });
    await expect(
      client.script.refreshOutput({
        runId: ended.runId,
        seq: 0,
        key: "pr_url",
      }),
    ).resolves.toEqual({ answer: null });
    await expect(
      client.flow.rerunStep({ runId: ended.runId, seq: 1 }),
    ).resolves.toEqual({ target: null });
    await expect(
      client.flow.oneMoreRound({ runId: ended.runId, seq: 1 }),
    ).resolves.toEqual({ target: null });
    await expect(
      client.flow.enterOutput({
        runId: ended.runId,
        seq: 1,
        key: "notes",
        value: "x".repeat(64 * 1024 + 1),
      }),
    ).rejects.toThrow("FLOW.VALUE_REFUSED");
    const field = { repoId, flow: "ship", input: "issue" };
    await expect(
      client.flow.suggest({ ...field, query: "login" }),
    ).resolves.toEqual({ answer: null });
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

    expect(added.session?.title).toBe("/research the logout");
    expect(added.flowStep).toBeNull();
    await vi.waitFor(async () => {
      await expect(client.flow.run({ sessionId: ADDED })).resolves.toEqual(
        expect.objectContaining({ flowName: "ship", stepIndex: 0 }),
      );
    });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toBeNull();
  });

  it("asks once about the script a flow starts with, approves it, and creates the task on that step", async () => {
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      { name: "checked", text: CHECKED_TEXT },
    ]);
    fakeFlowDiskOf(app).putScripts(ROOT, { "scripts/check.sh": CHECK });
    const launch = { repoId, prompt: "/checked the logout", ...CHOICES };

    const { missing, questions } = await client.flow.prepare(launch);

    expect(missing).toEqual([]);
    expect(questions).toEqual([
      expect.objectContaining({
        level: "project",
        root: ROOT,
        script: "scripts/check.sh",
        reason: "new",
        content: CHECK,
        diff: null,
      }),
    ]);
    await expect(client.flow.trust({ ...launch, questions })).resolves.toEqual({
      trusted: 1,
    });
    await expect(client.flow.prepare(launch)).resolves.toEqual({
      flow: "checked",
      refused: null,
      missing: [],
      missingAgents: [],
      secrets: [],
      signIns: [],
      permissionMode: "own",
      flowTrusts: [],
      tools: null,
      questions: [],
    });
    const created = await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/checked the logout",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    expect(created.sessions).toEqual([]);
    expect(created.flowStep).toEqual({
      kind: "step",
      runId: expect.any(String),
      seq: 0,
    });
  });

  it("writes a flow step of a run whole, with the flow it runs", async () => {
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      {
        name: "release",
        text: "steps:\n  - skill: research\n  - flow: /final\n",
      },
      { name: "final", text: "steps:\n  - skill: implement\n" },
    ]);
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/release the logout",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });

    const run = await client.flow.run({ sessionId: SESSION });

    expect(run?.steps[1]).toEqual({
      kind: "flow",
      id: "final",
      flow: "final",
      foreach: false,
      transition: "goes-on",
      outputs: {},
      status: null,
      round: 0,
    });
  });

  it("writes the child run a flow: step plays, and the flow: step a sub-step plays in", async () => {
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      {
        name: "release",
        text: "steps:\n  - skill: research\n  - flow: /final\n",
      },
      { name: "final", text: "steps:\n  - skill: implement\n" },
    ]);
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/release the logout",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    const { runId } = await client.flow.next({
      sessionId: SESSION,
      fromStep: 0,
    });

    const final = await vi.waitFor(async () => {
      const { runs } = await client.flow.taskRuns({ taskIds: [TASK] });
      const sub = runs[0]?.steps[1]?.sub ?? null;
      expect(sub?.steps).toHaveLength(1);
      return { runs, sub };
    });

    expect(final.runs.map((run) => run.runId)).toEqual([runId]);
    expect(final.runs[0]?.steps[0]?.sub).toBeNull();
    expect(final.sub).toEqual({
      runId: expect.any(String),
      flowName: "final",
      status: "running",
      stop: null,
      paused: false,
      stepIndex: 0,
      stepCount: 1,
      steps: [
        {
          seq: 0,
          stepId: "implement",
          round: 0,
          looped: false,
          earlierSessionIds: [],
          status: "running",
          target: { kind: "session", sessionId: expect.any(String) },
          item: null,
          kept: false,
          variants: null,
          keepFailure: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          agent: "claude",
          workflow: null,
        },
      ],
    });
    const read = await client.flow.runStep({
      runId: final.sub?.runId ?? "",
      seq: 0,
    });
    expect(read?.run.parent).toEqual({
      runId,
      seq: 1,
      flowName: "release",
      stepId: "final",
      stepIndex: 1,
      stepCount: 2,
    });
  });

  it("suspends a run on an ask step until its answer, then on a confirm step until its approval", async () => {
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      { name: "asked", text: ASKED_TEXT },
    ]);
    const created = await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/asked the logout",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    const runId =
      created.flowStep?.kind === "step" ? created.flowStep.runId : "";

    const asked = await client.flow.runStep({ runId, seq: 0 });

    expect(asked?.run).toEqual(
      expect.objectContaining({
        status: "suspended",
        suspension: {
          kind: "ask",
          question: "Which scope?",
          fields: [
            {
              name: "note",
              type: "text",
              label: null,
              required: false,
              options: [],
            },
          ],
          buttons: ["go", "stop"],
          continues: false,
          notify: null,
        },
      }),
    );
    await expect(
      client.flow.answerStep({ runId, seq: 0, answer: "maybe", fields: {} }),
    ).resolves.toEqual({ handled: false });
    await expect(
      client.flow.answerStep({
        runId,
        seq: 0,
        answer: "go",
        fields: { note: "only the logout" },
      }),
    ).resolves.toEqual({ handled: true });
    await expect(client.flow.runStep({ runId, seq: 1 })).resolves.toEqual(
      expect.objectContaining({
        run: expect.objectContaining({
          status: "suspended",
          suspension: {
            kind: "approval",
            payload: "/implement the logout",
            notify: null,
          },
        }),
      }),
    );
    const approved = await client.flow.approveStep({ runId, seq: 1 });
    expect(approved.target).toEqual({
      kind: "session",
      sessionId: expect.any(String),
    });
    await expect(client.flow.rejectStep({ runId, seq: 1 })).resolves.toEqual({
      handled: false,
    });
  });

  it("pauses, resumes, stops and restarts a run, and skips none of its steps while one runs", async () => {
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/ship add a button",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    const runId = (await client.flow.run({ sessionId: SESSION }))?.runId ?? "";

    await expect(client.flow.pauseRun({ runId })).resolves.toEqual({
      handled: true,
    });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toEqual(
      expect.objectContaining({ paused: true, stop: null }),
    );
    await expect(client.flow.resumeRun({ runId })).resolves.toEqual({
      target: { kind: "session", sessionId: SESSION },
    });
    await expect(
      client.flow.skipStep({ runId, seq: 0, to: null }),
    ).resolves.toEqual({
      target: null,
    });
    await expect(client.flow.continueStep({ runId, seq: 0 })).resolves.toEqual({
      target: null,
    });
    await expect(
      client.flow.restartRun({ runId, index: 0, args: null }),
    ).resolves.toEqual({ target: null });

    await expect(client.flow.stopRun({ runId })).resolves.toEqual({
      handled: true,
    });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toEqual(
      expect.objectContaining({ status: "canceled", paused: false }),
    );

    const restarted = await client.flow.restartRun({
      runId,
      index: 0,
      args: "the logout button",
    });
    const again =
      restarted.target?.kind === "session" ? restarted.target.sessionId : "";
    await expect(client.flow.run({ sessionId: again })).resolves.toEqual(
      expect.objectContaining({
        status: "running",
        seq: 1,
        round: 1,
        steps: [
          expect.objectContaining({
            args: "the logout button",
            prompt: "/research the logout button",
          }),
          expect.objectContaining({ status: null }),
        ],
      }),
    );
  });

  it("leaves no lane out of a run whose merge holds no conflict", async () => {
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/ship add a button",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    const runId = (await client.flow.run({ sessionId: SESSION }))?.runId ?? "";

    await expect(
      client.flow.leaveLaneOut({ runId, seq: 1, lane: "docs" }),
    ).resolves.toEqual({ handled: false });
    await expect(client.flow.run({ sessionId: SESSION })).resolves.toEqual(
      expect.objectContaining({ status: "running" }),
    );
  });

  it("asks nothing about a step whose servers run no file of the repo", async () => {
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/ship add a button",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    await vi.waitFor(async () => {
      await expect(
        client.flow.prepareStep({ sessionId: SESSION }),
      ).resolves.toMatchObject({ flow: "ship", questions: [] });
    });

    await expect(
      client.flow.trustStep({ sessionId: SESSION, questions: [] }),
    ).resolves.toEqual({ trusted: 0 });
  });

  it("shows what a run started again keeps, starts it, and numbers it among the task's runs", async () => {
    await client.task.create({
      orgId: null,
      id: TASK,
      prompt: "/ship add a button",
      repoId,
      session: { id: SESSION, ...CHOICES },
    });
    const runId = (await client.flow.run({ sessionId: SESSION }))?.runId ?? "";
    await client.flow.stopRun({ runId });

    const view = await client.flow.runAgainView({ runId, from: "base" });
    const again = { runId, from: "base", ab: null } as const;
    const check = await client.flow.prepareAgain(again);
    await expect(
      client.flow.trustAgain({ ...again, questions: check.questions }),
    ).resolves.toEqual({ trusted: 0 });
    const started = await client.flow.runAgain(again);

    expect(check).toMatchObject({ flow: "ship", questions: [] });
    expect(view).toEqual(
      expect.objectContaining({
        runId,
        flowName: "ship",
        number: 2,
        refused: null,
        flowGone: false,
        unchanged: false,
        ab: null,
      }),
    );
    expect(view.rows.map(({ kept, reason }) => [kept, reason])).toEqual([
      [false, "unfinished"],
      [false, "after"],
    ]);
    expect(started.target?.kind).toBe("session");
    const { runs } = await client.flow.taskRuns({ taskIds: [TASK] });
    expect(
      runs.map(({ number, status, numbered }) => [number, status, numbered]),
    ).toEqual(
      expect.arrayContaining([
        [1, "canceled", true],
        [2, "running", true],
      ]),
    );
  });

  it("groups the flows by place, with the chain of skills of each", async () => {
    await expect(client.flow.groups()).resolves.toEqual({
      groups: [
        expect.objectContaining({
          kind: "project",
          repoPath: ROOT,
          label: "platform",
          path: ".verdikt/flows/",
          baseRefMissing: false,
          flows: [
            expect.objectContaining({
              id: `project:${ROOT}:ship`,
              inputCount: 0,
              chain: [
                { label: "research", path: null },
                { label: "implement", path: null },
              ],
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
              chain: [{ label: "deploy", path: null }],
            }),
          ],
        }),
      ],
    });
  });

  it("reads a flow, a project flow at its base, and opens its file in the default editor", async () => {
    await expect(client.flow.get({ id: "personal::solo" })).resolves.toEqual(
      expect.objectContaining({
        id: "personal::solo",
        path: "~/.verdikt/flows/solo.yaml",
        defaults: {
          model: null,
          effort: null,
          permissions: null,
          trustTools: false,
        },
        inputs: [],
        steps: [
          {
            id: "deploy",
            kind: "skill",
            next: [{ to: null, answer: null }],
            skill: "deploy",
            args: null,
            description: null,
            transition: "waits",
            model: null,
            effort: null,
            takesLaunchText: true,
            agent: null,
            with: null,
            arguments: null,
            tools: [],
            confirm: false,
            problem: "Step 1 calls /deploy, a skill this repo does not have.",
            place: {
              line: 2,
              column: null,
              excerpt: [
                { number: 1, text: "steps:", mark: null },
                {
                  number: 2,
                  text: "  - skill: deploy",
                  mark: { start: 11, end: 17 },
                },
              ],
            },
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
        local: null,
        launchAsk: "text",
        inputs: [],
        onCheckout: false,
        launchable: true,
        source: {
          kind: "base",
          ref: "origin/main",
          commit: "a1b2c3d4e5f60718",
        },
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

  it("reads a flow whose parts run in their own worktree and join at a merge: all step", async () => {
    fakeFlowDiskOf(app).put(`${ROOT}/.verdikt/flows`, [
      {
        name: "parts",
        text: [
          "steps:",
          "  - skill: research",
          "    id: parts",
          "    workspace: own",
          "    foreach: |",
          "      api",
          "      web",
          "  - merge: all",
          "  - skill: implement",
          "",
        ].join("\n"),
      },
    ]);

    const flow = await client.flow.get({ id: `project:${ROOT}:parts` });

    expect(
      flow?.steps.map(({ id, kind, problem }) => ({ id, kind, problem })),
    ).toEqual([
      { id: "parts", kind: "skill", problem: null },
      { id: "merge", kind: "merge", problem: null },
      { id: "implement", kind: "skill", problem: null },
    ]);
  });

  it("compares a project flow's file with its base, step by step", async () => {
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
        ".verdikt/flows/ship.yaml":
          "description: Research then implement\nsteps:\n  - skill: research\n",
        ".claude/skills/research/SKILL.md": "",
        ".claude/skills/implement/SKILL.md": "",
      },
    });

    const changes = await client.flow.changes({
      id: `project:${ROOT}:ship`,
      taskId: null,
    });

    expect(changes).toEqual({
      baseRef: "origin/main",
      base: expect.objectContaining({
        steps: [
          expect.objectContaining({ id: "research", change: "same" }),
          expect.objectContaining({ id: "implement", change: "added" }),
        ],
        count: { added: 1, changed: 0, removed: 0, linksChanged: 0 },
      }),
      sinceRequest: null,
    });
    await expect(
      client.flow.changes({ id: "personal::solo", taskId: null }),
    ).resolves.toEqual({ baseRef: null, base: null, sinceRequest: null });
  });

  it("refuses to open a flow the catalog does not know", async () => {
    await expect(
      client.flow.open({ id: "personal::gone" }),
    ).rejects.toMatchObject({ code: "FLOW.NOT_FOUND" });
  });
});
