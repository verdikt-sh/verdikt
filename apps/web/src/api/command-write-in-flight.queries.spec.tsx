import type { Task, TaskList } from "@repo/sdk";
import {
  partialMatchKey,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCommandWriteFeed } from "~/api/command-write.queries";
import {
  useArchiveSettled,
  useCreateTask,
  useRenameTask,
  useRestoreSettled,
  useRetryWorktree,
} from "~/api/task.mutations";
import {
  type MemberSessionStart,
  useStartMemberSession,
} from "~/api/team.mutations";
import { commentThreadsQuery, taskListQuery } from "~/lib/host-queries";
import { taskLabelsQuery } from "~/lib/label-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import type { NewTask } from "~/lib/task-cache";
import { unsavedChangesOf } from "~/lib/unsaved-changes";

type Answer = PromiseWithResolvers<unknown>;

const host = vi.hoisted(() => ({
  tasks: [] as unknown[],
  comments: [] as string[],
  listed: 0,
  commentsRead: 0,
  labelsRead: 0,
  answers: new Map<string, unknown>(),
  listHeld: null as Promise<unknown> | null,
  connection: "connected",
  onConnection: new Set<() => void>(),
  send: null as ((modules: string[]) => void) | null,
}));

function answerOf(name: string): Answer {
  const known = host.answers.get(name) as Answer | undefined;
  if (known !== undefined) {
    return known;
  }
  const answer = Promise.withResolvers<unknown>();
  host.answers.set(name, answer);
  return answer;
}

function waits(name: string) {
  return (input: { id?: string; taskId?: string }): Promise<unknown> =>
    answerOf(`${name} ${input.id ?? input.taskId ?? ""}`).promise;
}

async function* writes(signal: AbortSignal | undefined) {
  const left = new Promise<null>((resolve) => {
    signal?.addEventListener("abort", () => {
      resolve(null);
    });
  });
  for (;;) {
    const sent = new Promise<string[]>((resolve) => {
      host.send = resolve;
    });
    const modules = await Promise.race([sent, left]);
    if (modules === null) {
      return;
    }
    yield { modules };
  }
}

vi.mock("~/hooks/use-current-organisation", () => ({
  useShownSpace: () => ({ current: null }),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const names = [
    "checkpoint",
    "taskPanel",
    "session",
    "flow",
    "variant",
    "document",
  ];
  const client = {
    ...Object.fromEntries(names.map((name) => [name, {}])),
    archive: {},
    automation: { archived: {}, archivedRuns: {} },
    label: {
      tasks: () => {
        host.labelsRead += 1;
        return Promise.resolve({ tasks: [] });
      },
    },
    script: { get: {} },
    team: { pickUp: waits("pickUp") },
    comment: {
      listThreads: () => {
        host.commentsRead += 1;
        return Promise.resolve({ threads: [...host.comments] });
      },
    },
    task: {
      list: async () => {
        host.listed += 1;
        const tasks = [...host.tasks];
        await host.listHeld;
        return { tasks, flowConversations: [], toolConversations: [] };
      },
      archived: {},
      create: waits("create"),
      rename: waits("rename"),
      archiveSettled: waits("archiveSettled"),
      restoreSettled: waits("restoreSettled"),
      retryWorktree: waits("retryWorktree"),
      worktreePresence: {},
    },
    system: {
      watchCommandWrites: (_: unknown, options: { signal?: AbortSignal }) =>
        Promise.resolve(writes(options.signal)),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => host.connection,
    onHostConnectionChange: (listener: () => void) => {
      host.onConnection.add(listener);
      return () => host.onConnection.delete(listener);
    },
  };
});

const OLD = "0190a4c0-0000-7000-8000-000000000001";
const FIRST = "0190a4c0-0000-7000-8000-000000000002";
const SECOND = "0190a4c0-0000-7000-8000-000000000003";

let queryClient: QueryClient;
let versions: string[][];

function taskOf(
  id: string,
  { title = id, status = "ready" }: { title?: string; status?: string } = {},
): Task {
  return {
    id,
    title,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: null,
    worktree: { kind: "worktree", status, path: null, failure: null },
    state: "on",
  } as Task;
}

function newTask(id: string, labels: NewTask["labels"] = []): NewTask {
  return {
    id,
    prompt: id,
    title: id,
    labels,
    orgId: null,
    repoName: "platform",
    worktreeKind: "worktree",
    session: { id: `session of ${id}`, agent: "claude" },
  } as unknown as NewTask;
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function shownTasks(): readonly Task[] {
  return (
    queryClient.getQueryData<TaskList>(taskListQuery().queryKey)?.tasks ?? []
  );
}

function shownTitle(id: string): string | undefined {
  return shownTasks().find((task) => task.id === id)?.title;
}

function shownStatus(id: string): string | undefined {
  return shownTasks().find((task) => task.id === id)?.worktree.status;
}

function shownComments(): unknown {
  return queryClient.getQueryData<{ threads: unknown }>(
    commentThreadsQuery(OLD, "plan.md").queryKey,
  )?.threads;
}

function setConnection(status: string): void {
  host.connection = status;
  for (const listener of host.onConnection) {
    listener();
  }
}

async function commandWritesDuring(list: Promise<unknown>): Promise<void> {
  host.listHeld = list;
  host.send?.(["task"]);
  await pass().finally(() => {
    host.listHeld = null;
  });
}

async function pass(ms = 0): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

async function openPage() {
  const { result } = renderHook(
    () => {
      useCommandWriteFeed();
      useQuery(taskListQuery());
      useQuery(commentThreadsQuery(OLD, "plan.md"));
      useQuery(taskLabelsQuery(null));
      return {
        create: useCreateTask(),
        rename: useRenameTask(),
        pickUp: useStartMemberSession(),
        archiveSettled: useArchiveSettled(),
        restoreSettled: useRestoreSettled(),
        retryWorktree: useRetryWorktree(),
      };
    },
    { wrapper },
  );
  await pass();
  return result.current;
}

async function commandWrites(...modules: string[]): Promise<void> {
  host.send?.(modules);
  await pass();
}

async function commandComments(text: string): Promise<void> {
  host.comments.push(text);
  await commandWrites("comment");
}

function renameOnHost(id: string, title: string): void {
  host.tasks = (host.tasks as Task[]).map((task) =>
    task.id === id ? { ...task, title } : task,
  );
}

async function commandRenames(id: string, title: string): Promise<void> {
  renameOnHost(id, title);
  await commandWrites("task");
}

function hostSaves(id: string): void {
  host.tasks = [taskOf(id, { status: "creating" }), ...host.tasks];
}

async function hostAnswersCreation(id: string): Promise<void> {
  const made = taskOf(id);
  host.tasks = (host.tasks as Task[]).map((task) =>
    task.id === id ? made : task,
  );
  answerOf(`create ${id}`).resolve(made);
  await pass();
}

beforeEach(() => {
  vi.useFakeTimers();
  host.tasks = [taskOf(OLD)];
  host.comments = [];
  host.listed = 0;
  host.commentsRead = 0;
  host.labelsRead = 0;
  host.answers.clear();
  host.listHeld = null;
  host.connection = "connected";
  versions = [];
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.getQueryCache().subscribe(() => {
    versions.push(shownTasks().map(({ id }) => id));
  });
});

afterEach(() => {
  queryClient.clear();
  vi.useRealTimers();
});

describe("a command that writes while a task is being created", () => {
  it("shows its comment at once, though the host has not saved the task", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    await pass();

    await commandComments("Which key?");

    expect(shownComments()).toEqual(["Which key?"]);
    expect(queryClient.isMutating()).toBe(1);
  });

  it("never takes the new task out of the list, and shows a new title once the host saved the task", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    await pass();
    versions = [];

    await commandRenames(OLD, "Renamed by an agent");
    expect(shownTitle(OLD)).toBe(OLD);
    expect(shownTitle(FIRST)).toBe(FIRST);

    hostSaves(FIRST);
    await pass(100);

    expect(shownTitle(OLD)).toBe("Renamed by an agent");
    expect(shownStatus(FIRST)).toBe("creating");
    expect(queryClient.isMutating()).toBe(1);
    await hostAnswersCreation(FIRST);
    expect(shownStatus(FIRST)).toBe("ready");
    expect(versions.every((ids) => ids.includes(FIRST))).toBe(true);
  });

  it("shows a new title at once when the host already saved the task", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    hostSaves(FIRST);
    await pass();

    await commandRenames(OLD, "Renamed by an agent");

    expect(shownTitle(OLD)).toBe("Renamed by an agent");
    expect(shownStatus(FIRST)).toBe("creating");
  });

  it("asks less and less often whether the host saved the task, and no more once the creation failed", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    await pass();
    await commandRenames(OLD, "Renamed by an agent");
    const before = host.listed;

    await pass(90_000);

    expect(host.listed - before).toBeLessThanOrEqual(10);
    expect(shownTitle(FIRST)).toBe(FIRST);
    answerOf(`create ${FIRST}`).reject(new Error("no such repo"));
    await pass();
    expect(shownTitle(FIRST)).toBeUndefined();
    expect(shownTitle(OLD)).toBe("Renamed by an agent");
    const settled = host.listed;
    await pass(200_000);
    expect(host.listed).toBe(settled);
  });

  it("reads no more for a burst of writes than when nothing is in flight", async () => {
    const page = await openPage();
    const burst = async (): Promise<number[]> => {
      const from = [host.listed, host.commentsRead];
      for (let write = 0; write < 30; write += 1) {
        await commandRenames(OLD, `Title ${write}`);
      }
      return [host.listed - (from[0] ?? 0), host.commentsRead - (from[1] ?? 0)];
    };
    const quiet = await burst();
    page.create.mutate(newTask(FIRST));
    hostSaves(FIRST);
    await pass();

    const [lists = 0, comments = 0] = await burst();

    expect(quiet).toEqual([30, 30]);
    expect(comments).toBe(30);
    expect(lists).toBe(31);
    expect(shownTitle(OLD)).toBe("Title 29");
  });

  it.each([
    { labels: [], reads: 1 },
    { labels: [{ key: "area", value: "web" }], reads: 0 },
  ])(
    "rereads the labels $reads time(s) before the creation ends, when it carries $labels",
    async ({ labels, reads }) => {
      const page = await openPage();
      page.create.mutate(newTask(FIRST, labels));
      hostSaves(FIRST);
      await pass();
      const before = host.labelsRead;

      await commandWrites("label");
      await pass(1000);

      expect(host.labelsRead - before).toBe(reads);
      await hostAnswersCreation(FIRST);
      expect(host.labelsRead - before).toBe(1);
    },
  );

  it("keeps both tasks when two creations overlap, and the first made stays made", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    hostSaves(FIRST);
    await pass();
    const slowList = Promise.withResolvers<unknown>();
    await commandWritesDuring(slowList.promise);
    page.create.mutate(newTask(SECOND));
    await pass();
    versions = [];
    await commandRenames(OLD, "Renamed by an agent");
    await hostAnswersCreation(FIRST);
    slowList.resolve(null);
    await pass();
    hostSaves(SECOND);
    await pass(1000);

    expect(shownTitle(OLD)).toBe("Renamed by an agent");
    expect(shownStatus(FIRST)).toBe("ready");
    expect(shownStatus(SECOND)).toBe("creating");
    expect(
      versions.every((ids) => ids.includes(FIRST) && ids.includes(SECOND)),
    ).toBe(true);
  });

  it("reads the list again after a creation that ended during the reread", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    hostSaves(FIRST);
    await pass();
    page.create.mutate(newTask(SECOND));
    hostSaves(SECOND);
    await pass();
    await commandWrites("task");
    const slowList = Promise.withResolvers<unknown>();
    await commandWritesDuring(slowList.promise);

    await hostAnswersCreation(FIRST);
    slowList.resolve(null);
    await pass();

    expect(shownStatus(FIRST)).toBe("ready");
    expect(shownStatus(SECOND)).toBe("creating");
  });

  it("reads the list again when a second creation cut the reread short", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    hostSaves(FIRST);
    await pass();
    await commandWrites("task");
    renameOnHost(OLD, "Renamed by an agent");
    await commandWritesDuring(new Promise(() => undefined));

    page.create.mutate(newTask(SECOND));
    hostSaves(SECOND);
    await pass(100);

    expect(queryClient.isMutating()).toBe(2);
    expect(shownTitle(OLD)).toBe("Renamed by an agent");
  });

  it("asks the host nothing more once the connection dropped, and follows again after it", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    await pass();
    await commandRenames(OLD, "Renamed by an agent");

    act(() => {
      setConnection("lost");
    });
    await pass(100);
    const dropped = host.listed;
    await pass(60_000);
    expect(host.listed).toBe(dropped);
    answerOf(`create ${FIRST}`).reject(new Error("the host is gone"));
    await pass();
    act(() => {
      setConnection("connected");
    });
    await pass();
    await commandRenames(OLD, "Renamed again");

    expect(shownTitle(OLD)).toBe("Renamed again");
  });
});

describe("a command that writes while something else is in flight", () => {
  it.each(["archiveSettled", "restoreSettled"] as const)(
    "shows its writes at once during %s, which waits for the host's work to end",
    async (wait) => {
      const page = await openPage();
      page[wait].mutate({ taskId: FIRST });
      await pass();

      await commandComments("Which key?");
      await commandRenames(OLD, "Renamed by an agent");

      expect(queryClient.isMutating()).toBe(1);
      expect(shownComments()).toEqual(["Which key?"]);
      expect(shownTitle(OLD)).toBe("Renamed by an agent");
    },
  );

  it("waits for the worktree of a task to be made again, as for any change that does not say what it touches", async () => {
    const page = await openPage();
    page.retryWorktree.mutate({ taskId: FIRST });
    await pass();

    await commandComments("Which key?");
    expect(shownComments()).toEqual([]);

    answerOf(`retryWorktree ${FIRST}`).resolve(null);
    await pass();
    expect(shownComments()).toEqual(["Which key?"]);
  });

  it("keeps the session of a task being picked up, which the host saves last", async () => {
    const page = await openPage();
    page.pickUp.mutate({
      taskId: FIRST,
      repoId: "platform",
      title: FIRST,
      memberName: "Ada",
      repoName: "platform",
      session: { id: SECOND, taskId: FIRST, prompt: "Go on" },
    } as unknown as MemberSessionStart);
    await pass();
    hostSaves(FIRST);

    await commandRenames(OLD, "Renamed by an agent");
    await pass(1000);

    expect(shownTasks()[0]?.sessions.map(({ id }) => id)).toEqual([SECOND]);
    answerOf(`pickUp ${FIRST}`).reject(new Error("no such repo"));
    await pass();
    expect(shownTitle(OLD)).toBe("Renamed by an agent");
  });

  it("waits for a rename, whose new title stays shown", async () => {
    const page = await openPage();
    page.rename.mutate({ taskId: OLD, title: "Mine" });
    await pass();

    await commandComments("Which key?");
    await commandWrites("task");

    expect(shownTitle(OLD)).toBe("Mine");
    expect(shownComments()).toEqual([]);
    host.tasks = [taskOf(OLD, { title: "Mine" })];
    answerOf(`rename ${OLD}`).resolve(null);
    await pass();
    expect(shownTitle(OLD)).toBe("Mine");
    expect(shownComments()).toEqual(["Which key?"]);
  });

  it("waits for a comment being sent, though a creation is in flight too", async () => {
    const page = await openPage();
    page.create.mutate(newTask(FIRST));
    await pass();
    const { queryKey } = commentThreadsQuery(OLD, "plan.md");
    const sent = Promise.withResolvers<null>();
    const sending = queryClient.getMutationCache().build(
      queryClient,
      optimisticMutation(queryClient, {
        queryKey,
        mutationKey: queryKey,
        call: () => sent.promise,
        apply: ({ threads }: { threads: string[] }, text: string) => ({
          threads: [...threads, text],
        }),
        revert: (list) => list,
      }),
    );
    const done = sending.execute("Mine");
    await pass();

    await commandComments("Which key?");
    expect(shownComments()).toEqual(["Mine"]);

    host.comments.push("Mine");
    sent.resolve(null);
    await pass();
    await done;
    expect(shownComments()).toEqual(["Which key?", "Mine"]);
    expect(queryClient.isMutating()).toBe(1);
  });

  it.each([
    { change: "create", labels: [] },
    { change: "create", labels: [{ key: "area", value: "web" }] },
    { change: "archiveSettled", labels: [] },
    { change: "restoreSettled", labels: [] },
  ] as const)(
    "writes on the page nothing but what $change, with $labels, says it changes",
    async ({ change, labels }) => {
      const page = await openPage();
      const written = vi.spyOn(queryClient, "setQueryData");
      const writtenToo = vi.spyOn(queryClient, "setQueriesData");
      if (change === "create") {
        page.create.mutate(newTask(FIRST, [...labels]));
      } else {
        page[change].mutate({ taskId: FIRST });
      }
      await pass();

      const [pending] = queryClient
        .getMutationCache()
        .findAll({ status: "pending" });
      const said = pending === undefined ? [] : unsavedChangesOf(pending);
      const touched = written.mock.calls.map(([queryKey]) => queryKey);

      expect(pending).toBeDefined();
      expect(writtenToo).not.toHaveBeenCalled();
      expect(touched).toHaveLength(said.length);
      for (const queryKey of touched) {
        expect(
          said.some((unsaved) => partialMatchKey(queryKey, unsaved.queryKey)),
        ).toBe(true);
      }
    },
  );
});
