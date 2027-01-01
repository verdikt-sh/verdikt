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
import { ToolService, USUAL_RULES } from "@repo/core/modules/tool/tool.service";
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeTaskCreationOf } from "@repo/core/test-utils/task-creation-testing";
import {
  fakeToolDiskOf,
  PROJECT_TOOLS,
  TOOL_BED_ROOT,
} from "@repo/core/test-utils/tool-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { HostContract, ToolQuestion } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";

const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;

const SOURCE =
  "# Search videos.\n# inputs:\n#   query: { type: text }\n# outputs: [count]\n";

describe("the tool routes", () => {
  let app: INestApplicationContext;
  let channel: MessageChannel;
  let client: ContractRouterClient<HostContract>;
  let disk: ReturnType<typeof fakeToolDiskOf>;
  let repoId: string;

  beforeEach(async () => {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: {
          encrypt: (plain) => Promise.resolve(plain),
          decrypt: (cipher) => Promise.resolve(cipher),
        },
        testServerFile: null,
      }),
      { logger: false },
    );
    app.get(SystemService).markReady();
    channel = new MessageChannel();
    new HostRpcServer(hostRouter, () => undefined).connect(channel.port2, {
      queryBus: app.get(QueryBus),
      commandBus: app.get(CommandBus),
      scripts: app.get(ScriptService),
      sessions: app.get(SessionService),
      documents: app.get(DocumentService),
      archives: app.get(ArchiveService),
      sync: app.get(SyncService),
      automations: app.get(AutomationService),
      insights: app.get(InsightsService),
      deviceStorage: app.get(DeviceStorageService),
      labels: app.get(LabelService),
      costs: app.get(CostService),
      team: app.get(TeamService),
      flows: app.get(FlowService),
      tools: app.get(ToolService),
      problemReports: app.get(ProblemReportService),
      agentAccounts: app.get(AgentAccountService),
      commandQuestions: app.get(CommandQuestionService),
      questionFeed: new CommandQuestionFeed(app.get(CommandQuestionService)),
      commandWrites: new CommandWrites(),
    });
    client = createORPCClient(new RPCLink({ port: channel.port1 }));
    disk = fakeToolDiskOf(app);
    disk.put(`${PROJECT_TOOLS}/videos/search.py`, SOURCE);
    const { git, picker } = fakeTaskCreationOf(app);
    git.addRepository({ root: TOOL_BED_ROOT, userName: "Ada" });
    picker.answer(TOOL_BED_ROOT);
    const repo = await client.repo.add();
    if (repo === null) {
      throw new Error("the fake picker gave no folder");
    }
    repoId = repo.id;
  });

  afterEach(async () => {
    channel.port1.close();
    await app.close();
  });

  it("lists the tools, opens one and deletes it", async () => {
    const { groups, personal } = await client.tool.groups();
    expect(personal).toEqual([]);
    expect(groups).toMatchObject([{ repoId, repoName: "platform" }]);
    const tools = groups[0]?.tools ?? [];
    expect(tools).toMatchObject([
      {
        name: "videos/search",
        description: "Search videos.",
        inputs: [{ name: "query", type: "text" }],
        outputs: [{ name: "count", type: "text", required: true }],
        trust: "new",
      },
    ]);
    const file = tools[0]?.file ?? "";

    await expect(
      client.tool.get({ repoId, name: "videos/search" }),
    ).resolves.toMatchObject({
      source: SOURCE,
      approval: {
        content: `--- videos/search.py\n${SOURCE}`,
        diff: null,
        holdsMore: false,
        loadsOutside: false,
      },
      changedBy: null,
      runsIn: TOOL_BED_ROOT,
      foundSecrets: [],
      envFileUnreadable: false,
      changedAt: "2026-01-01T00:00:00.000Z",
    });

    await expect(
      client.tool.remove({ repoId, name: "videos/search", file }),
    ).resolves.toBeNull();
    await expect(client.tool.groups()).resolves.toEqual({
      groups: [{ repoId, repoName: "platform", tools: [] }],
      personal: [],
    });
    await expect(
      client.tool.get({ repoId, name: "videos/search" }),
    ).resolves.toBeNull();
    await expect(
      client.tool.showFile({
        repoId,
        name: "videos/search",
        file,
        with: "editor",
      }),
    ).rejects.toMatchObject({ code: "TOOL.NOT_FOUND" });
  });

  it("tells which flows run a tool, and which let a skill step use it", async () => {
    fakeFlowDiskOf(app).put(`${TOOL_BED_ROOT}/.verdikt/flows`, [
      { name: "find", text: "steps:\n  - tool: videos/search\n" },
      {
        name: "watch",
        text: "steps:\n  - skill: implement\n    tools: [videos]\n",
      },
    ]);

    await expect(client.tool.uses()).resolves.toEqual({
      uses: [
        {
          repoId,
          name: "videos/search",
          usedBy: ["find"],
          allowedIn: ["watch"],
        },
      ],
    });
  });

  it("tells a page that watches when a tool goes", async () => {
    const changes = await client.tool.watchCatalog();
    const first = changes.next();

    await client.tool.remove({
      repoId,
      name: "videos/search",
      file: ".verdikt/tools/videos/search.py",
    });

    await expect(first).resolves.toEqual({ done: false, value: {} });
    await changes.return(undefined);
  });

  it("lists the files of the main checkout for a value that is a file", async () => {
    fakeTaskCreationOf(app).files.plant(TOOL_BED_ROOT, ["data/clients.csv"]);

    await expect(client.tool.files({ repoId })).resolves.toEqual({
      files: ["data/clients.csv"],
      truncated: false,
    });
  });

  it("runs a tool, follows its call and lists it", async () => {
    const stop = new AbortController();
    const changed = await client.tool.watchCalls(undefined, {
      signal: stop.signal,
    });
    const first = changed.next();
    const asked = {
      repoId,
      name: "videos/search",
      given: { values: { query: ["cats"] }, arguments: [] },
    };
    await expect(
      client.tool.run({
        ...asked,
        shown: { level: "project", fingerprint: "another version" },
        trusts: true,
      }),
    ).resolves.toEqual({ answer: { kind: "changed" } });
    const tool = await client.tool.get({ repoId, name: "videos/search" });
    const { answer } = await client.tool.run({
      ...asked,
      shown: {
        level: "project",
        fingerprint: tool?.approval.fingerprint ?? "",
      },
      trusts: true,
    });
    if (answer.kind !== "started") {
      throw new Error("the tool did not start");
    }
    const { callId } = answer;

    const seen = [];
    for await (const { call } of await client.tool.watchCall({
      callId,
      after: 0,
    })) {
      seen.push(call);
    }
    expect(seen.at(-1)).toMatchObject({
      id: callId,
      name: "videos/search",
      level: "project",
      caller: { kind: "person" },
      given: { values: { query: ["cats"] }, arguments: [] },
      status: "failed",
      ending: "not-started",
      failure: "python3 is not on your PATH.",
      outputs: null,
    });
    await expect(first).resolves.toEqual({ done: false, value: {} });
    const listed = { id: callId, status: "failed", exitCode: null };
    await expect(
      client.tool.calls({
        repoId,
        name: "videos/search",
        level: "project",
        limit: 10,
      }),
    ).resolves.toMatchObject({ calls: [listed] });
    await expect(client.tool.lastCalls()).resolves.toMatchObject({
      calls: [{ repoId, call: listed }],
    });
    await expect(client.tool.stop({ callId })).resolves.toBeNull();
    await expect(
      client.tool.stop({ callId: "0190a3c2-7b1e-7c00-8000-0000000000aa" }),
    ).rejects.toMatchObject({ code: "TOOL.CALL_NOT_FOUND" });
    stop.abort();
    await changed.return(undefined);
  });

  it("names the helper that changed in the question of an agent and in the one of a launch", async () => {
    const helper = `${PROJECT_TOOLS}/videos/_client.py`;
    disk.put(helper, "URL = 'one'\n");
    const tool = await client.tool.get({ repoId, name: "videos/search" });
    await client.tool.run({
      repoId,
      name: "videos/search",
      given: { values: { query: ["cats"] }, arguments: [] },
      shown: {
        level: "project",
        fingerprint: tool?.approval.fingerprint ?? "",
      },
      trusts: true,
    });
    disk.put(helper, "URL = 'two'\n");
    const diff = {
      added: 1,
      removed: 1,
      files: ["videos/_client.py"],
      lines: expect.arrayContaining([
        expect.objectContaining({ change: "added", text: "URL = 'two'" }),
      ]),
    };

    await app.get(ToolService).run({
      repoId,
      name: "videos/search",
      worktree: null,
      caller: { kind: "agent", taskId: TASK, sessionId: TASK, agent: "Claude" },
      rules: USUAL_RULES,
      shown: null,
      trusts: false,
      given: { values: { query: ["cats"] }, arguments: [] },
    });
    const stop = new AbortController();
    const questions = await client.tool.watchQuestions(undefined, {
      signal: stop.signal,
    });
    let asked: ToolQuestion | undefined;
    while (asked === undefined) {
      const { value, done } = await questions.next();
      if (done === true) {
        throw new Error("the stream of the questions ended");
      }
      [asked] = value.questions;
    }
    expect(asked.ask).toMatchObject({ kind: "trust", trust: "changed", diff });

    const { git } = fakeTaskCreationOf(app);
    git.addRepository({
      root: TOOL_BED_ROOT,
      userName: "Ada",
      originHead: "origin/main",
    });
    git.commitBase({
      root: TOOL_BED_ROOT,
      commit: "abc1234def5678abc1234def5678abc1234def56",
      tree: {
        ".verdikt/tools/videos/search.py": SOURCE,
        ".verdikt/tools/videos/_client.py": "URL = 'two'\n",
      },
    });
    const { tools } = await client.flow.prepare({
      repoId,
      prompt: "Compare the views",
      ...CHOICES,
    });
    expect(tools?.questions).toMatchObject([
      { name: "videos/search", reason: "changed", diff },
    ]);
    stop.abort();
    await questions.return(undefined);
  });

  it("streams the questions of the tools, takes their answer, and lists the calls of the task", async () => {
    disk.put(
      `${PROJECT_TOOLS}/videos/search.py`,
      "# Search videos.\n# confirm: true\n# secrets: [VIDEO_KEY]\n",
    );
    const stop = new AbortController();
    const questions = await client.tool.watchQuestions(undefined, {
      signal: stop.signal,
    });
    const changes = await client.tool.watchTaskCalls(
      { taskId: TASK },
      { signal: stop.signal },
    );
    const changed = changes.next();
    await expect(questions.next()).resolves.toEqual({
      done: false,
      value: { questions: [] },
    });
    const caller = {
      kind: "agent",
      taskId: TASK,
      sessionId: TASK,
      agent: "Claude",
    } as const;
    await app.get(ToolService).run({
      repoId,
      name: "videos/search",
      worktree: null,
      caller,
      rules: USUAL_RULES,
      shown: null,
      trusts: false,
      given: { values: {}, arguments: ["cats"] },
    });
    const nextOf = async (kind: string): Promise<ToolQuestion> => {
      for (;;) {
        const { value, done } = await questions.next();
        if (done === true) {
          throw new Error("the stream of the questions ended");
        }
        const question = value.questions.find(({ ask }) => ask.kind === kind);
        if (question !== undefined) {
          return question;
        }
      }
    };
    const yes = {
      answer: "yes",
      keepWhileEditing: true,
      secret: null,
    } as const;

    const trust = await nextOf("trust");
    expect(trust).toMatchObject({ taskId: TASK, caller, by: "Claude" });
    await expect(
      client.tool.answer({ questionId: trust.id, ...yes }),
    ).resolves.toEqual({ outcome: "done", notSaved: null });
    const confirm = await nextOf("confirm");
    await client.tool.answer({ questionId: confirm.id, ...yes });
    const secret = await nextOf("secret");
    await expect(
      client.tool.answer({ questionId: secret.id, ...yes, secret: "x" }),
    ).resolves.toEqual({
      outcome: "not-saved",
      notSaved: { state: "refused", refusal: "short" },
    });
    await expect(
      client.tool.answer({ questionId: secret.id, ...yes, answer: "no" }),
    ).resolves.toEqual({ outcome: "denied", notSaved: null });
    await expect(
      client.tool.answer({ questionId: trust.id, ...yes }),
    ).resolves.toEqual({ outcome: "gone", notSaved: null });

    await expect(changed).resolves.toEqual({ done: false, value: {} });
    await vi.waitFor(async () => {
      await expect(
        client.tool.taskCalls({ taskId: TASK }),
      ).resolves.toMatchObject({
        calls: [{ name: "videos/search", caller, status: "refused" }],
      });
    });
    stop.abort();
    await questions.return(undefined);
    await changes.return(undefined);
  });
});
