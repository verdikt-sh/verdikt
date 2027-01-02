import type { TaskList } from "@repo/sdk";

import { NORTHWIND_ID } from "~/__tests__/server-state";

export function taskListOf(
  taskId: string,
  agents: readonly string[],
): TaskList {
  return {
    tasks: [
      {
        id: taskId,
        title: "Fix the login",
        orgId: NORTHWIND_ID,
        pinned: false,
        pickedUp: null,
        sessions: agents.map((agent, index) => ({
          id: `0190a4c0-0000-7000-9000-00000000000${String(index)}`,
          title: "Write the tests",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: "2026-11-16T10:00:00.000Z",
          conversationMissing: false,
          agent,
        })),
        repoName: "platform",
        branch: "ada/fix-the-login",
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/worktrees/platform/fix-the-login",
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
