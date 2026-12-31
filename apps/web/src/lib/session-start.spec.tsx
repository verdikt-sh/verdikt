import type { CreateSessionInput } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCreateSession } from "~/api/session.mutations";
import {
  useAskNewFlow,
  useChangeFlow,
  useCreateTask,
  useWriteTool,
} from "~/api/task.mutations";
import { useStartMemberSession } from "~/api/team.mutations";

const host = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  start: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => new Promise(() => undefined),
      create: host.create,
      newFlow: host.create,
      writeTool: host.create,
      changeFlow: host.create,
    },
    team: { pickUp: () => Promise.resolve({}) },
    session: { create: host.create, start: host.start },
    flow: { changes: {} },
    server: { get: () => new Promise(() => undefined) },
    preference: { get: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const REPO_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const CHOICES = {
  id: SESSION_ID,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;
const LAUNCH = {
  prompt: "Fix the login",
  inputs: null,
  from: "base",
  withoutTools: [] as string[],
  askToolsOf: [] as string[],
} as const;
const SESSION: CreateSessionInput = { ...CHOICES, ...LAUNCH, taskId: TASK_ID };
const CONVERSATION = { id: TASK_ID, session: CHOICES } as const;

const PLACES: Readonly<Record<string, () => { send: () => Promise<unknown> }>> =
  {
    "New task": () => {
      const { mutateAsync } = useCreateTask();
      return {
        send: () =>
          mutateAsync({
            ...LAUNCH,
            id: TASK_ID,
            startRef: null,
            repoId: REPO_ID,
            stepsAgent: null,
            orgId: null,
            session: CHOICES,
            labels: [],
            repoName: "platform",
            title: "Fix the login",
            worktreeKind: "worktree",
          }),
      };
    },
    "New session": () => {
      const { mutateAsync } = useCreateSession();
      return { send: () => mutateAsync(SESSION) };
    },
    "a session on the task of a member": () => {
      const { mutateAsync } = useStartMemberSession();
      return {
        send: () =>
          mutateAsync({
            taskId: TASK_ID,
            repoId: REPO_ID,
            title: "Fix the login",
            memberName: "Ada",
            repoName: "platform",
            session: SESSION,
          }),
      };
    },
    "a new flow": () => {
      const { mutateAsync } = useAskNewFlow();
      return {
        send: () =>
          mutateAsync({
            ...CONVERSATION,
            repoId: REPO_ID,
            level: "project",
            from: null,
            name: "ship",
            request: "Ship it",
          }),
      };
    },
    "a change of a flow": () => {
      const { mutateAsync } = useChangeFlow();
      return {
        send: () =>
          mutateAsync({ ...CONVERSATION, flowId: "ship", request: "Ship it" }),
      };
    },
    "a tool": () => {
      const { mutateAsync } = useWriteTool();
      return {
        send: () =>
          mutateAsync({
            ...CONVERSATION,
            repoId: REPO_ID,
            name: "deploy",
            purpose: "new",
            request: "Deploy it",
          }),
      };
    },
  };

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  host.create.mockReset().mockResolvedValue({});
  host.start.mockReset().mockResolvedValue({});
});

describe.each(Object.entries(PLACES))("%s", (_place, usePlace) => {
  it("has the host start the agent once the session is made, even when its page was left", async () => {
    const made = Promise.withResolvers<unknown>();
    host.create.mockReturnValue(made.promise);
    const { result, unmount } = renderHook(usePlace, { wrapper });
    act(() => {
      result.current.send().catch(() => undefined);
    });
    await vi.waitFor(() => {
      expect(host.create).toHaveBeenCalledOnce();
    });
    expect(host.start).not.toHaveBeenCalled();

    unmount();
    made.resolve({});

    await vi.waitFor(() => {
      expect(host.start).toHaveBeenCalledExactlyOnceWith({
        sessionId: SESSION_ID,
      });
    });
  });

  it("asks for no start when the host refuses to make it", async () => {
    host.create.mockRejectedValue(new Error("refused"));
    const { result } = renderHook(usePlace, { wrapper });

    await act(() => result.current.send().catch(() => undefined));

    expect(host.start).not.toHaveBeenCalled();
  });

  it("is made all the same when the start cannot be asked", async () => {
    host.start.mockRejectedValue(new Error("the host is gone"));
    const { result } = renderHook(usePlace, { wrapper });

    await act(async () => {
      await expect(result.current.send()).resolves.toBeDefined();
    });
  });
});
