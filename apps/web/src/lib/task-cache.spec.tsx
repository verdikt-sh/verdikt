import type { Session, Task, TaskList } from "@repo/sdk";
import { expect, it } from "vitest";

import { toolConversation } from "~/__tests__/tools";
import {
  withoutSession,
  withoutTask,
  withSessionBack,
  withSessionUnder,
  withTaskBack,
  withTaskOnTop,
} from "~/lib/task-cache";

function task(id: string): Task {
  return {
    id,
    title: `Task ${id}`,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
  };
}

function session(id: string): Session {
  return {
    id,
    title: `Session ${id}`,
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function sessionIdsOf(list: TaskList): Record<string, string[]> {
  return Object.fromEntries(
    list.tasks.map(({ id, sessions }) => [id, sessions.map((one) => one.id)]),
  );
}

function idsOf(list: TaskList): string[] {
  return list.tasks.map(({ id }) => id);
}

const BEFORE: TaskList = {
  tasks: [task("t1"), task("t2"), task("t3")],
  flowConversations: [],
  toolConversations: [],
  automationRuns: [],
};

it("takes an archived task out of the list, and leaves the list alone for an unknown one", () => {
  expect(idsOf(withoutTask(BEFORE, "t2"))).toEqual(["t1", "t3"]);
  expect(idsOf(withoutTask(BEFORE, "t9"))).toEqual(["t1", "t2", "t3"]);
});

it("puts a refused archive's task back where it was, keeping what changed since", () => {
  const since: TaskList = {
    tasks: [task("t0"), task("t1"), task("t3")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };

  expect(idsOf(withTaskBack(since, { taskId: "t2", before: BEFORE }))).toEqual([
    "t0",
    "t1",
    "t2",
    "t3",
  ]);
});

it("puts nothing back when the task is already listed or was never cached", () => {
  expect(withTaskBack(BEFORE, { taskId: "t2", before: BEFORE })).toBe(BEFORE);
  const without = withoutTask(BEFORE, "t2");
  expect(withTaskBack(without, { taskId: "t9", before: BEFORE })).toBe(without);
});

it("puts a restored task on top of the list, moving it there when it is already listed", () => {
  const restored = { ...task("t3"), state: "off" as const };

  expect(idsOf(withTaskOnTop(withoutTask(BEFORE, "t3"), restored))).toEqual([
    "t3",
    "t1",
    "t2",
  ]);
  const moved = withTaskOnTop(BEFORE, restored);
  expect(idsOf(moved)).toEqual(["t3", "t1", "t2"]);
  expect(moved.tasks[0]).toBe(restored);
});

const WITH_SESSIONS: TaskList = {
  tasks: [
    { ...task("t1"), sessions: [session("s1"), session("s2"), session("s3")] },
    { ...task("t2"), sessions: [session("s4")] },
  ],
  flowConversations: [],
  toolConversations: [],
  automationRuns: [],
};

it("takes an archived session out of its task, and keeps the task and its other sessions", () => {
  const without = withoutSession(WITH_SESSIONS, {
    taskId: "t1",
    sessionId: "s2",
  });

  expect(sessionIdsOf(without)).toEqual({ t1: ["s1", "s3"], t2: ["s4"] });
  expect(without.tasks[0]).toMatchObject({ id: "t1", state: "on" });
  expect(
    sessionIdsOf(
      withoutSession(WITH_SESSIONS, { taskId: "t1", sessionId: "s9" }),
    ),
  ).toEqual({ t1: ["s1", "s2", "s3"], t2: ["s4"] });
});

it("puts a refused archive's session back where it was, keeping what changed since", () => {
  const since: TaskList = {
    tasks: [
      {
        ...task("t1"),
        sessions: [session("s0"), session("s1"), session("s3")],
      },
      { ...task("t2"), sessions: [session("s4")] },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };

  expect(
    sessionIdsOf(
      withSessionBack(since, {
        place: { taskId: "t1", sessionId: "s2" },
        before: WITH_SESSIONS,
      }),
    ),
  ).toEqual({ t1: ["s0", "s1", "s2", "s3"], t2: ["s4"] });
});

it("puts no session back when it is still listed, was never cached, or its task left", () => {
  const place = { taskId: "t1", sessionId: "s2" };
  expect(withSessionBack(WITH_SESSIONS, { place, before: WITH_SESSIONS })).toBe(
    WITH_SESSIONS,
  );
  const without = withoutSession(WITH_SESSIONS, place);
  expect(
    withSessionBack(without, {
      place: { taskId: "t1", sessionId: "s9" },
      before: WITH_SESSIONS,
    }),
  ).toBe(without);
  const taskGone = withoutTask(without, "t1");
  expect(withSessionBack(taskGone, { place, before: WITH_SESSIONS })).toBe(
    taskGone,
  );
});

it("puts a restored session back under its task, newest id first, and leaves the other tasks alone", () => {
  const list: TaskList = {
    tasks: [
      { ...task("t1"), sessions: [session("s3"), session("s1")] },
      { ...task("t2"), sessions: [session("s4")] },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
  const restored = { ...session("s2"), state: "off" as const };

  const back = withSessionUnder(list, { taskId: "t1", session: restored });

  expect(sessionIdsOf(back)).toEqual({ t1: ["s3", "s2", "s1"], t2: ["s4"] });
  expect(back.tasks[1]).toBe(list.tasks[1]);
  expect(
    sessionIdsOf(
      withSessionUnder(list, { taskId: "t1", session: session("s0") }),
    ),
  ).toEqual({ t1: ["s3", "s1", "s0"], t2: ["s4"] });
});

it("replaces a session already listed under its task instead of adding it twice", () => {
  const restored = { ...session("s2"), state: "off" as const };

  const back = withSessionUnder(WITH_SESSIONS, {
    taskId: "t1",
    session: restored,
  });

  expect(sessionIdsOf(back).t1).toHaveLength(3);
  expect(back.tasks[0]?.sessions).toContain(restored);
});

it("takes an archived tool conversation out of its list, and puts it back when that is refused", () => {
  const talk = toolConversation();
  const { id } = talk.task;
  const before: TaskList = { ...BEFORE, toolConversations: [talk] };

  const without = withoutTask(before, id);
  expect(without.toolConversations).toEqual([]);
  expect(without.tasks).toEqual(BEFORE.tasks);
  expect(
    withTaskBack(without, { taskId: id, before }).toolConversations,
  ).toEqual([talk]);
});
