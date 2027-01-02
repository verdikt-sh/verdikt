import type { Session, Task, TaskList } from "@repo/sdk";
import type { QuitAnswer, QuitSubject } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as Container from "~/features/session-status/quit-confirm.container";
import type * as HostQueries from "~/lib/host-queries";

let container: typeof Container;
let queries: typeof HostQueries;

const host = vi.hoisted(() => ({
  answers: [] as QuitAnswer[],
  requests: new Set<(subject: QuitSubject) => void>(),
  list: {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  } as TaskList,
}));

const DIALOG = "~/features/session-status/components/quit-confirm-dialog";

function dialogLoadsWhen(loaded: Promise<unknown>): void {
  vi.doMock(DIALOG, async (importOriginal) => {
    await loaded;
    return importOriginal();
  });
}

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: {
      pickUp: () => new Promise(() => undefined),
      documentPath: () => Promise.resolve({ path: null }),
    },
    task: {
      list: () => Promise.resolve(host.list),
      create: () => Promise.resolve(null),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
    answerQuit: (answer: QuitAnswer) => {
      host.answers.push(answer);
    },
    onQuitRequest: (listener: (subject: QuitSubject) => void) => {
      host.requests.add(listener);
      return () => {
        host.requests.delete(listener);
      };
    },
  };
});

const AT = "2026-11-16T10:00:00.000Z";
const DIALOG_LOAD_MS = 50;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function session(index: number, status: Session["status"]): Session {
  return {
    id: `0190a4c0-0000-7000-9000-00000000000${String(index)}`,
    title: `Session ${String(index)}`,
    status,
    markedUnread: false,
    state: "on",
    lastActiveAt: AT,
    conversationMissing: false,
    agent: "claude",
  };
}

function task(index: number, sessions: Session[]): Task {
  return {
    id: `0190a4c0-0000-7000-8000-00000000000${String(index)}`,
    title: `Task ${String(index)}`,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions,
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

function show(list: TaskList | null) {
  const queryClient = new QueryClient();
  if (list !== null) {
    host.list = list;
    queryClient.setQueryData(queries.taskListQuery().queryKey, list);
  }
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <container.QuitConfirmContainer />
      </QueryClientProvider>,
    ),
  };
}

function requestQuit(subject: QuitSubject = "app"): void {
  act(() => {
    for (const listener of host.requests) {
      listener(subject);
    }
  });
}

beforeEach(async () => {
  vi.resetModules();
  container = await import("~/features/session-status/quit-confirm.container");
  queries = await import("~/lib/host-queries");
  host.answers.length = 0;
  host.requests.clear();
  host.list = {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
});

it("says it is asking only once the dialog is shown", async () => {
  const loaded = Promise.withResolvers<undefined>();
  dialogLoadsWhen(loaded.promise);
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  requestQuit();
  await act(() => sleep(DIALOG_LOAD_MS));
  expect(host.answers).toEqual([]);

  loaded.resolve(undefined);
  await screen.findByRole("dialog");
  expect(host.answers).toEqual(["asking"]);
});

it("never says it is asking when the dialog does not arrive, so the app quits on its own", async () => {
  dialogLoadsWhen(new Promise(() => undefined));
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  requestQuit();
  await act(() => sleep(DIALOG_LOAD_MS));

  expect(host.answers).toEqual([]);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
