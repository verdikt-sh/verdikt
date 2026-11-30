import { ORPCError } from "@orpc/client";
import type { TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  pathInWorktree,
  useOpenInEditor,
  useOpenPath,
} from "~/hooks/use-open-path";
import { taskListQuery } from "~/lib/host-queries";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const ZED = { id: "zed", kind: "editor", name: "Zed", hidden: false } as const;
const FINDER = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: false,
} as const;
const TARGET = { path: "src/auth/login.ts", line: 12, column: 5 };
const PICTURE = { path: "docs/shot.png", line: null, column: null };

const host = vi.hoisted(() => ({
  tasks: vi.fn<() => Promise<unknown>>(),
  list: vi.fn<() => Promise<unknown>>(),
  openFile: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
  checkPaths: vi.fn<(input: unknown) => Promise<unknown>>(),
  show: vi.fn<(tab: { path: string; lines?: string }) => void>(),
}));

vi.mock("~/hooks/use-show-in-reader", () => ({
  useShowInReader: () => host.show,
}));

vi.mock("~/lib/notify", () => ({ notify: host.notify }));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: { list: () => host.tasks(), create: () => host.tasks() },
    document: { checkPaths: (input: unknown) => host.checkPaths(input) },
    openIn: {
      list: () => host.list(),
      openFile: (input: unknown) => host.openFile(input),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function openPathOfTask() {
  return renderHook(() => useOpenPath(TASK_ID), { wrapper }).result;
}

function editorOfTask() {
  return renderHook(() => useOpenInEditor(TASK_ID), { wrapper }).result;
}

function listWith(worktree: TaskList["tasks"][number]["worktree"]): TaskList {
  return {
    tasks: [
      {
        id: TASK_ID,
        title: "Fix the login",
        pinned: false,
        pickedUp: null,
        sessions: [],
        repoName: "platform",
        branch: null,
        worktree,
        state: "on",
      },
    ],
  };
}

beforeEach(() => {
  host.tasks.mockReset();
  host.tasks.mockReturnValue(new Promise(() => undefined));
  host.list.mockReset();
  host.list.mockResolvedValue({ items: [FINDER, ZED], detected: true });
  host.openFile.mockReset();
  host.openFile.mockResolvedValue({
    outcome: "opened",
    name: "Zed",
    shown: "~/Verdikt/fix-login/src/auth/login.ts",
  });
  host.notify.mockReset();
  host.show.mockReset();
  host.checkPaths.mockReset();
  host.checkPaths.mockImplementation(async (input) => {
    const { paths } = input as { paths: string[] };
    return {
      paths: paths.map((path) => ({
        path,
        kind: path.endsWith(".png") ? "other" : "text",
      })),
    };
  });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

it("gives the root of the task's worktree, and none before the task list is read or while the worktree is being made", async () => {
  const result = openPathOfTask();
  expect(result.current.root).toBeNull();

  act(() => {
    queryClient.setQueryData(
      taskListQuery().queryKey,
      listWith({ status: "ready", path: "/w/fix-login", failure: null }),
    );
  });
  await waitFor(() => {
    expect(result.current.root).toBe("/w/fix-login");
  });

  act(() => {
    queryClient.setQueryData(
      taskListQuery().queryKey,
      listWith({ status: "creating", path: null, failure: null }),
    );
  });
  await waitFor(() => {
    expect(result.current.root).toBeNull();
  });
});

it("says a ⌘-click shows the path in the reader", () => {
  const result = openPathOfTask();

  expect(result.current.actionOf(TARGET)).toBe("shows it in the reader");
});

it("shows a text file of the task in the reader, at the line written after it", async () => {
  const result = openPathOfTask();

  act(() => {
    result.current.open(TARGET);
  });

  await waitFor(() => {
    expect(host.show).toHaveBeenCalledExactlyOnceWith({
      path: "src/auth/login.ts",
      lines: "12",
    });
  });
  expect(host.checkPaths).toHaveBeenCalledWith({
    taskId: TASK_ID,
    paths: ["src/auth/login.ts"],
  });
  expect(host.openFile).not.toHaveBeenCalled();
});

it("shows a path written from the worktree's root, or through . and .., as the file it names", async () => {
  host.tasks.mockResolvedValue(
    listWith({ status: "ready", path: "/w/fix-login", failure: null }),
  );
  const result = openPathOfTask();
  await waitFor(() => {
    expect(result.current.root).toBe("/w/fix-login");
  });

  act(() => {
    result.current.open({
      path: "/w/fix-login/./src/lib/../auth/login.ts",
      line: null,
      column: null,
    });
  });

  await waitFor(() => {
    expect(host.show).toHaveBeenCalledExactlyOnceWith({
      path: "src/auth/login.ts",
    });
  });
});

it("writes a path relative to the worktree, without . or ..", () => {
  expect(pathInWorktree("/w/fix-login/src/a.ts", "/w/fix-login/")).toBe(
    "src/a.ts",
  );
  expect(pathInWorktree("./src/./lib/../a.ts", "/w/fix-login")).toBe(
    "src/a.ts",
  );
  expect(pathInWorktree("src/a.ts", "/w/fix-login")).toBe("src/a.ts");
  expect(pathInWorktree("../other/a.ts", "/w/fix-login")).toBeNull();
  expect(pathInWorktree("/etc/hosts", "/w/fix-login")).toBeNull();
});

it("says a path that leaves the worktree is not in this task, without asking the host", async () => {
  host.tasks.mockResolvedValue(
    listWith({ status: "ready", path: "/w/fix-login", failure: null }),
  );
  const result = openPathOfTask();
  await waitFor(() => {
    expect(result.current.root).toBe("/w/fix-login");
  });

  act(() => {
    result.current.open({ path: "../other/a.ts", line: null, column: null });
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.FILE_NOT_FOUND", {
      path: "../other/a.ts",
    });
  });
  expect(host.checkPaths).not.toHaveBeenCalled();
  expect(host.show).not.toHaveBeenCalled();
});

it("says something unexpected happened when the host cannot check the path", async () => {
  host.checkPaths.mockRejectedValue(new Error("boom"));
  const result = openPathOfTask();

  act(() => {
    result.current.open(TARGET);
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(host.show).not.toHaveBeenCalled();
});

it("opens a file the reader cannot show in the default editor, then says which file opened where", async () => {
  const result = openPathOfTask();

  act(() => {
    result.current.open(PICTURE);
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.FILE_OPENED", {
      file: "shot.png",
      name: "Zed",
      target: "~/Verdikt/fix-login/src/auth/login.ts",
    });
  });
  expect(host.openFile).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    path: "docs/shot.png",
  });
  expect(host.show).not.toHaveBeenCalled();
});

it("shows the path as written when the host does not say where the file is", async () => {
  host.openFile.mockResolvedValue({
    outcome: "opened",
    name: null,
    shown: null,
  });
  const result = editorOfTask();
  await waitFor(() => {
    expect(result.current.name).toBe("Zed");
  });

  act(() => {
    result.current.open(TARGET.path);
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.FILE_OPENED", {
      file: "login.ts",
      name: "Zed",
      target: "src/auth/login.ts",
    });
  });
});

it("says the path is not in this task when the host finds no such file, and shows nothing", async () => {
  host.checkPaths.mockResolvedValue({
    paths: [{ path: "src/auth/login.ts", kind: null }],
  });
  const result = openPathOfTask();

  act(() => {
    result.current.open(TARGET);
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.FILE_NOT_FOUND", {
      path: "src/auth/login.ts",
    });
  });
  expect(host.show).not.toHaveBeenCalled();
  expect(host.openFile).not.toHaveBeenCalled();
});

it("says what the host refused, with the editor it meant to use", async () => {
  host.openFile.mockRejectedValue(new ORPCError("OPEN_IN.APP_MISSING"));
  const result = editorOfTask();
  await waitFor(() => {
    expect(result.current.name).toBe("Zed");
  });

  act(() => {
    result.current.open(TARGET.path);
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.APP_MISSING", {
      name: "Zed",
    });
  });
});

it("says something unexpected happened when the failure has no code", async () => {
  host.openFile.mockRejectedValue(new Error("boom"));
  const result = editorOfTask();
  await waitFor(() => {
    expect(result.current.name).toBe("Zed");
  });

  act(() => {
    result.current.open(TARGET.path);
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("UNEXPECTED", { name: "Zed" });
  });
});
