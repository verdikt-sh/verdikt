import type { TaskList } from "@repo/sdk";
import { expect, it } from "vitest";

import { withNewTitle, withOldTitle } from "~/lib/title-cache";

const TASK = "0190a4c0-0000-7000-8000-000000000001";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";

function list(task: string, session: string): TaskList {
  return {
    tasks: [
      {
        id: TASK,
        title: task,
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions: [
          {
            id: SESSION,
            title: session,
            status: "idle",
            markedUnread: false,
            state: "on",
            lastActiveAt: "2026-11-16T10:00:00.000Z",
            conversationMissing: false,
            agent: "claude",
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
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
}

function titles(cached: TaskList): [string | undefined, string | undefined] {
  const [task] = cached.tasks;
  return [task?.title, task?.sessions[0]?.title];
}

it("gives a task or a session its new title by the rule of a title, and nothing else", () => {
  const before = list("Fix the login", "Write tests");

  expect(
    titles(
      withNewTitle(before, {
        taskId: TASK,
        sessionId: null,
        title: "  Safari\nmore",
      }),
    ),
  ).toEqual(["Safari", "Write tests"]);
  expect(
    titles(
      withNewTitle(before, { taskId: TASK, sessionId: SESSION, title: "Ok" }),
    ),
  ).toEqual(["Fix the login", "Ok"]);
});

it("puts the old title back, unless the title changed meanwhile", () => {
  const before = list("Fix the login", "Write tests");
  const input = { taskId: TASK, sessionId: SESSION, title: "Ok" };

  expect(
    titles(withOldTitle(list("Fix the login", "Ok"), { input, before })),
  ).toEqual(["Fix the login", "Write tests"]);
  expect(
    titles(withOldTitle(list("Fix the login", "Other"), { input, before })),
  ).toEqual(["Fix the login", "Other"]);
  expect(
    titles(
      withOldTitle(list("Ok", "Write tests"), {
        input: { ...input, sessionId: null },
        before,
      }),
    ),
  ).toEqual(["Fix the login", "Write tests"]);
});

it("leaves the list as it is for a task it does not hold", () => {
  const before = list("Fix the login", "Write tests");
  const input = { taskId: "other", sessionId: null, title: "Ok" };

  expect(withOldTitle(before, { input, before })).toBe(before);
});
