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
import { handCommentTo } from "@repo/core/test-utils/comment-testing";
import { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import { CommandWrites } from "@repo/host/command/command-writes";
import { HostModule } from "@repo/host/host.module";
import { hostRouter } from "@repo/host/rpc/host.router";
import { HostRpcServer } from "@repo/host/rpc/rpc.server";
import type { CreateCommentThreadInput, HostContract } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";
const FIRST_ID = "0190a3c2-7b1e-7c00-8000-0000000000b2";
const REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000000b3";
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

const OPENING: CreateCommentThreadInput = {
  id: THREAD_ID,
  taskId: TASK_ID,
  path: "docs/plan.md",
  anchor: { unit: "block", exact: "the plan", prefix: "", suffix: null },
  comment: { id: FIRST_ID, body: "  Is this still true?  " },
};

let app: INestApplicationContext;
let channel: MessageChannel;
let client: ContractRouterClient<HostContract>;

function codeOf(value: unknown): string {
  if (!(value instanceof ORPCError)) {
    throw new TypeError("expected an ORPCError");
  }
  return value.code;
}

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
  new HostRpcServer(hostRouter, () => undefined).connect(channel.port2, {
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
});

afterEach(async () => {
  channel.port1.close();
  await app.close();
});

describe("comment threads over the host router", () => {
  it("calls the author who writes on this device You in solo", async () => {
    const author = await client.comment.author();

    expect(author).toEqual({ id: expect.any(String), name: "You" });
  });

  it("opens a thread, replies to it and lists it with its comments", async () => {
    const author = await client.comment.author();

    const created = await client.comment.createThread(OPENING);
    const replied = await client.comment.reply({
      threadId: THREAD_ID,
      id: REPLY_ID,
      body: "Yes.",
    });
    const listed = await client.comment.listThreads({
      taskId: TASK_ID,
      path: "docs/plan.md",
    });

    expect(created).toMatchObject({
      id: THREAD_ID,
      taskId: TASK_ID,
      path: "docs/plan.md",
      anchor: OPENING.anchor,
      createdAt: expect.stringMatching(ISO),
      resolvedAt: null,
      comments: [
        {
          id: FIRST_ID,
          author,
          body: "Is this still true?",
          createdAt: expect.stringMatching(ISO),
          editedAt: null,
          deleted: false,
        },
      ],
    });
    expect(replied.comments.map((comment) => comment.id)).toEqual([
      FIRST_ID,
      REPLY_ID,
    ]);
    expect(listed).toEqual({ threads: [replied] });
    await expect(
      client.comment.listThreads({ taskId: TASK_ID, path: "docs/other.md" }),
    ).resolves.toEqual({ threads: [] });
  });

  it("refuses a thread on a document that is not Markdown, and a reply to a thread that is not here", async () => {
    const refused = await safe(
      client.comment.createThread({ ...OPENING, path: "docs/plan.html" }),
    );
    const missing = await safe(
      client.comment.reply({ threadId: THREAD_ID, id: REPLY_ID, body: "Hi" }),
    );

    expect(codeOf(refused.error)).toBe("COMMENT.DOCUMENT_REFUSED");
    expect(codeOf(missing.error)).toBe("COMMENT.THREAD_NOT_FOUND");
  });

  it.each([
    [
      "an anchor key it does not know",
      { anchor: { ...OPENING.anchor, version: 1 } },
    ],
    [
      "an anchor that quotes no text",
      { anchor: { ...OPENING.anchor, exact: "" } },
    ],
    [
      "a thread id that is not a UUIDv7",
      { id: "0190a3c2-7b1e-4c00-8000-0000000000b1" },
    ],
  ])("refuses an opening with %s", async (_case, change) => {
    const refused = await safe(
      client.comment.createThread({ ...OPENING, ...change }),
    );

    expect(codeOf(refused.error)).toBe("BAD_REQUEST");
  });

  it("edits my comment, resolves and reopens the thread, and counts it while it is open", async () => {
    await client.comment.createThread(OPENING);

    const edited = await client.comment.edit({
      threadId: THREAD_ID,
      commentId: FIRST_ID,
      body: " Is this still right? ",
    });
    const opened = await client.comment.countOpen({ taskId: TASK_ID });
    const resolved = await client.comment.resolve({ threadId: THREAD_ID });
    const counted = await client.comment.countOpen({ taskId: TASK_ID });
    const reopened = await client.comment.reopen({ threadId: THREAD_ID });

    expect(edited.comments).toEqual([
      expect.objectContaining({
        body: "Is this still right?",
        editedAt: expect.stringMatching(ISO),
      }),
    ]);
    expect(opened).toEqual({ counts: [{ path: "docs/plan.md", open: 1 }] });
    expect(resolved.resolvedAt).toMatch(ISO);
    expect(counted).toEqual({ counts: [] });
    expect(reopened).toEqual({ ...edited, resolvedAt: null });
  });

  it("lists no unread comment on my own thread, and takes the read marks without an answer", async () => {
    await client.comment.createThread(OPENING);

    const read = await client.comment.markRead({
      threadId: THREAD_ID,
      upTo: FIRST_ID,
    });
    const unread = await client.comment.markUnread({
      threadId: THREAD_ID,
      commentId: FIRST_ID,
    });
    const allRead = await client.comment.markAllRead({
      taskId: TASK_ID,
      path: null,
    });

    expect([read, unread, allRead]).toEqual([null, null, null]);
    await expect(client.comment.listUnread()).resolves.toEqual({
      threads: [],
    });
  });

  it("keeps a deleted comment emptied while a reply follows it, and drops the thread with its last comment", async () => {
    await client.comment.createThread(OPENING);
    await client.comment.reply({
      threadId: THREAD_ID,
      id: REPLY_ID,
      body: "Yes.",
    });

    const kept = await client.comment.delete({
      threadId: THREAD_ID,
      commentId: FIRST_ID,
    });
    const dropped = await client.comment.delete({
      threadId: THREAD_ID,
      commentId: REPLY_ID,
    });

    expect(
      kept.thread?.comments.map((comment) => [comment.body, comment.deleted]),
    ).toEqual([
      ["", true],
      ["Yes.", false],
    ]);
    expect(dropped).toEqual({ thread: null });
    await expect(
      client.comment.listThreads({ taskId: TASK_ID, path: "docs/plan.md" }),
    ).resolves.toEqual({ threads: [] });
  });

  it("refuses to change a comment someone else wrote, and one that is no longer here", async () => {
    await client.comment.createThread(OPENING);
    await client.comment.reply({
      threadId: THREAD_ID,
      id: REPLY_ID,
      body: "Yes.",
    });
    await handCommentTo(app, {
      id: REPLY_ID,
      owner: "0190a3c2-7b1e-7c00-8000-0000000000a9",
    });
    await client.comment.delete({ threadId: THREAD_ID, commentId: FIRST_ID });

    const notMine = await safe(
      client.comment.edit({
        threadId: THREAD_ID,
        commentId: REPLY_ID,
        body: "Mine now",
      }),
    );
    const gone = await safe(
      client.comment.delete({ threadId: THREAD_ID, commentId: FIRST_ID }),
    );

    expect(codeOf(notMine.error)).toBe("COMMENT.NOT_THE_AUTHOR");
    expect(codeOf(gone.error)).toBe("COMMENT.NOT_FOUND");
  });
});
