import type { RestoreRunResponseDto } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import type { WorktreePresenceResponseDto } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.response.dto";
import type { ListedUncommitted } from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.response.dto";
import type {
  SessionState as CoreSessionState,
  SessionStatus as CoreSessionStatus,
} from "@repo/core/modules/session/session.service";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import type {
  WorktreeFailure as CoreWorktreeFailure,
  WorktreeStatus as CoreWorktreeStatus,
} from "@repo/core/modules/worktree/worktree.service";
import { storedTaskTitleOf } from "@repo/core/test-utils/task-creation-testing";
import {
  toArchived,
  toArchivedInEverySpace,
  toCreateTaskCommand,
  toRestoreOutcome,
  toRestoreRunSnapshot,
  toTask,
  toWorktreePresence,
} from "@repo/host/rpc/mappers/task.mapper";
import type {
  ArchivedInEverySpace,
  ArchivedList,
  CreateTaskInput,
  RestoreFailureCause,
  RestoreStep,
  SessionState,
  SessionStatus,
  TaskState,
  RestoreRun,
  UncommittedFile,
  WorktreeFailure,
  WorktreePresence,
  WorktreeStatus,
} from "@repo/sdk";
import { taskTitleOf } from "@repo/sdk/task-title";
import { describe, expect, expectTypeOf, it } from "vitest";

it("names the same worktree states and failures in the contract and in core", () => {
  expectTypeOf<WorktreeStatus>().toEqualTypeOf<CoreWorktreeStatus>();
  expectTypeOf<WorktreeFailure>().toEqualTypeOf<CoreWorktreeFailure>();
});

it("names the same uncommitted file statuses in the contract and in core", () => {
  expectTypeOf<UncommittedFile["status"]>().toEqualTypeOf<
    ListedUncommitted["files"][number]["status"]
  >();
});

it("names the same restore steps and failure causes in the contract and in core", () => {
  expectTypeOf<RestoreStep>().toEqualTypeOf<RestoreRunResponseDto["step"]>();
  expectTypeOf<RestoreFailureCause>().toEqualTypeOf<
    NonNullable<RestoreRunResponseDto["failure"]>["cause"]
  >();
  expectTypeOf<RestoreRun["kind"]>().toEqualTypeOf<
    RestoreRunResponseDto["kind"]
  >();
});

it("names the same worktree presence in the contract and in core", () => {
  expectTypeOf<WorktreePresence["kind"]>().toEqualTypeOf<
    WorktreePresenceResponseDto["kind"]
  >();
  expectTypeOf<
    NonNullable<WorktreePresence["branch"]>["state"]
  >().toEqualTypeOf<
    Extract<WorktreePresenceResponseDto, { kind: "missing" }>["branch"]["state"]
  >();
});

it("gives a worktree's presence back as the contract names it", () => {
  const branch = { name: "ada/fix", state: "gone" as const, base: "main" };

  expect(toWorktreePresence({ kind: "present" })).toEqual({
    kind: "present",
    shown: null,
    branch: null,
  });
  expect(
    toWorktreePresence({
      kind: "missing",
      shown: "~/Verdikt/worktrees/fix",
      branch,
    }),
  ).toEqual({ kind: "missing", shown: "~/Verdikt/worktrees/fix", branch });
});

it("gives a restore run and each restore outcome back as the contract names them", () => {
  const run = {
    kind: "new-worktree" as const,
    step: "worktree" as const,
    failure: { cause: "branch-elsewhere" as const, detail: "/code/other" },
    sessionId: null,
    worktree: {
      path: "/Users/ada/Verdikt/worktrees/fix",
      shown: "~/Verdikt/worktrees/fix",
      branch: "ada/fix",
      base: "main",
    },
    documents: { count: 2, folder: ".verdikt/tasks/fix" },
    port: 3000,
  };

  expect(toRestoreRunSnapshot({ run, next: 3 })).toEqual({ run, next: 3 });
  expect(
    toRestoreRunSnapshot({ run: { ...run, failure: null }, next: 4 }),
  ).toEqual({ run: { ...run, failure: null }, next: 4 });
  expect(toRestoreRunSnapshot({ run: null, next: 0 })).toEqual({
    run: null,
    next: 0,
  });
  expect(
    toRestoreOutcome({
      outcome: "done",
      path: "/Users/ada/Verdikt/worktrees/fix",
      shown: "~/Verdikt/worktrees/fix",
      conflict: { paths: ["logo.png"], commit: "c0ffee" },
    }),
  ).toEqual({
    outcome: "done",
    path: "/Users/ada/Verdikt/worktrees/fix",
    shown: "~/Verdikt/worktrees/fix",
    step: null,
    conflict: { paths: ["logo.png"], commit: "c0ffee" },
  });
  expect(
    toRestoreOutcome({ outcome: "failed", step: "launch", conflict: null }),
  ).toEqual({
    outcome: "failed",
    path: null,
    shown: null,
    step: "launch",
    conflict: null,
  });
  expect(toRestoreOutcome({ outcome: "none", conflict: null })).toEqual({
    outcome: "none",
    path: null,
    shown: null,
    step: null,
    conflict: null,
  });
});

it("names the same task states in the contract and in core", () => {
  expectTypeOf<TaskState>().toEqualTypeOf<CreateTaskResponseDto["state"]>();
});

it("names the same session statuses and states in the contract and in core", () => {
  expectTypeOf<SessionStatus>().toEqualTypeOf<CoreSessionStatus>();
  expectTypeOf<SessionState>().toEqualTypeOf<CoreSessionState>();
});

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

it("gives the archives back as the contract names them, with their dates in ISO", () => {
  expectTypeOf(toArchived).returns.toEqualTypeOf<ArchivedList>();
  const at = new Date("2026-11-14T10:00:00.000Z");
  const list: ListArchivedResponseDto = {
    tasks: [
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000001",
        title: "Rate card export",
        repoName: "billing",
        flowName: "ship",
        sessionCount: 2,
        documentCount: null,
        onCheckout: false,
        archivedAt: at,
        orgId: NORTHWIND,
      },
    ],
    toolConversations: [],
    flowConversations: [
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000003",
        flowId: "personal::notes",
        flowName: "notes",
        request: "Add a judge step",
        place: "Personal",
        archivedAt: at,
        orgId: null,
      },
    ],
    sessions: [
      {
        id: "0190a3c2-7b1e-7c00-9000-000000000002",
        title: "Benchmark against staging",
        taskId: "0190a3c2-7b1e-7c00-8000-000000000002",
        taskTitle: "Rate limiting on the public API",
        repoName: "platform",
        archivedAt: at,
        orgId: null,
      },
    ],
  };

  expect(toArchived(list)).toStrictEqual({
    tasks: [
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000001",
        title: "Rate card export",
        repoName: "billing",
        flowName: "ship",
        sessionCount: 2,
        documentCount: null,
        onCheckout: false,
        archivedAt: "2026-11-14T10:00:00.000Z",
      },
    ],
    toolConversations: [],
    flowConversations: [
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000003",
        flowId: "personal::notes",
        flowName: "notes",
        request: "Add a judge step",
        place: "Personal",
        archivedAt: "2026-11-14T10:00:00.000Z",
      },
    ],
    sessions: [
      {
        id: "0190a3c2-7b1e-7c00-9000-000000000002",
        title: "Benchmark against staging",
        taskId: "0190a3c2-7b1e-7c00-8000-000000000002",
        taskTitle: "Rate limiting on the public API",
        repoName: "platform",
        archivedAt: "2026-11-14T10:00:00.000Z",
      },
    ],
  });
});

it("marks each archive of every space with its space", () => {
  expectTypeOf(
    toArchivedInEverySpace,
  ).returns.toEqualTypeOf<ArchivedInEverySpace>();
  const at = new Date("2026-11-14T10:00:00.000Z");

  const every = toArchivedInEverySpace({
    tasks: [
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000001",
        title: "Rate card export",
        repoName: "billing",
        flowName: null,
        sessionCount: 1,
        documentCount: null,
        onCheckout: false,
        archivedAt: at,
        orgId: NORTHWIND,
      },
    ],
    toolConversations: [],
    flowConversations: [],
    sessions: [],
  });

  expect(every.tasks).toStrictEqual([
    {
      id: "0190a3c2-7b1e-7c00-8000-000000000001",
      title: "Rate card export",
      repoName: "billing",
      flowName: null,
      sessionCount: 1,
      documentCount: null,
      onCheckout: false,
      archivedAt: "2026-11-14T10:00:00.000Z",
      orgId: NORTHWIND,
    },
  ]);
});

it("passes the first session's choices into the command, and its sessions out with when each was last active", () => {
  const input: CreateTaskInput = {
    orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
    id: "0190a3c2-7b1e-7c00-8000-000000000001",
    prompt: "/ship",
    inputs: { goal: "Fix the login" },
    repoId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
    from: "base",
    startRef: "refs/remotes/origin/next",
    withoutTools: [],
    askToolsOf: [],
    session: {
      id: "0190a3c2-7b1e-7c00-9000-000000000001",
      agent: "codex",
      model: "sonnet",
      effort: "xhigh",
      permissionMode: "ask",
      fastMode: true,
    },
    labels: [{ key: "client", value: "acme" }],
  };
  Reflect.set(input.session, "smuggled", true);

  expect(toCreateTaskCommand(input).props.orgId).toBe(input.orgId);
  expect(toCreateTaskCommand(input).props.startRef).toBe(
    "refs/remotes/origin/next",
  );
  expect(toCreateTaskCommand(input).props.inputs).toStrictEqual({
    goal: "Fix the login",
  });
  expect(toCreateTaskCommand(input).props.labels).toStrictEqual([
    { key: "client", value: "acme" },
  ]);
  expect(toCreateTaskCommand(input).props.session).toStrictEqual({
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    agent: "codex",
    model: "sonnet",
    effort: "xhigh",
    permissionMode: "ask",
    fastMode: true,
  });
  expect(
    toTask({
      id: input.id,
      title: "Fix the login",
      orgId: null,
      pinned: false,
      pickedUp: null,
      sessions: [
        {
          id: input.session.id,
          title: "Fix the login",
          status: "idle",
          markedUnread: true,
          state: "off",
          lastActiveAt: new Date("2026-11-16T10:00:00.000Z"),
          conversationMissing: true,
          agent: "codex",
        },
      ],
      repoName: "platform",
      branch: null,
      worktree: {
        kind: "worktree",
        status: "ready",
        path: "/repos/platform",
        failure: null,
      },
      state: "on",
    }).sessions,
  ).toEqual([
    {
      id: input.session.id,
      title: "Fix the login",
      status: "idle",
      markedUnread: true,
      state: "off",
      lastActiveAt: "2026-11-16T10:00:00.000Z",
      conversationMissing: true,
      agent: "codex",
    },
  ]);
});

describe("the title the page shows before the host answers", () => {
  it.each([
    ["a single line", "Fix the login"],
    ["blank lines first", "\n   \n\t\nFix the login"],
    ["several lines", "Fix the login\nIt fails on Safari.\nAnd on Firefox."],
    [
      "whitespace around the first line",
      "  \t Fix the login \t \nthen the logout",
    ],
    ["Windows line endings", "\r\nFix the login\r\nthen the logout"],
    ["more than 120 characters", "é".repeat(130)],
    ["a cut that lands on a space", `${"a".repeat(119)} b`],
    ["characters outside the BMP", "😀".repeat(121)],
    ["only whitespace", " \n\t\n  "],
    ["nothing", ""],
  ])("is the one the host stores, for %s", (_case, prompt) => {
    expect(taskTitleOf(prompt)).toBe(storedTaskTitleOf(prompt));
  });
});
