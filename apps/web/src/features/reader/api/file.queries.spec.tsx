import type { FileKind, FileRead } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  useCheckPaths,
  useFollowWorktreeFiles,
  useKeepMemberDocuments,
  useListWorktreeFilesAgain,
  useSearchedWorktreeFiles,
} from "~/features/reader/api/file.queries";
import { orpc } from "~/lib/host";

type FileList = { files: string[]; truncated: boolean; next: number };

type CheckInput = { taskId: string; paths: string[] };

const host = vi.hoisted(() => ({
  readDocument: vi.fn(),
  listFiles: vi.fn<(input: unknown) => Promise<FileList>>(),
  watchFiles:
    vi.fn<
      (
        input: unknown,
        options?: { signal?: AbortSignal },
      ) => Promise<AsyncIterable<unknown>>
    >(),
  checkPaths:
    vi.fn<
      (
        input: CheckInput,
      ) => Promise<{ paths: { path: string; kind: FileKind | null }[] }>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { readDocument: host.readDocument },
    document: {
      listFiles: (input: unknown) => host.listFiles(input),
      watchFiles: (input: unknown, options?: { signal?: AbortSignal }) =>
        host.watchFiles(input, options),
      checkPaths: (input: CheckInput) => host.checkPaths(input),
    },
  };
  return {
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const PAGE: FileRead = {
  kind: "html",
  size: 12,
  modifiedAt: "2026-11-15T09:00:00.000Z",
  content: "<h1>Plan</h1>",
  fingerprint: "plan.html@12",
  tooLarge: false,
};

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

function useFollowedFiles(taskId: string, ready: boolean) {
  const files = useSearchedWorktreeFiles({ taskId, ready }, true);
  useFollowWorktreeFiles(taskId, ready);
  return files;
}

async function* published(...lists: FileList[]) {
  for (const list of lists) {
    yield await Promise.resolve(list);
  }
  await new Promise(() => undefined);
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  host.listFiles.mockReset();
  host.watchFiles.mockReset();
  host.checkPaths.mockReset();
  host.checkPaths.mockImplementation(({ paths }) =>
    Promise.resolve({
      paths: paths.map((path) => ({
        path,
        kind: path.endsWith(".png") ? "other" : "text",
      })),
    }),
  );
});

it("reads the worktree's files, then writes each list the host publishes into it", async () => {
  host.listFiles.mockResolvedValue({
    files: ["README.md"],
    truncated: false,
    next: 1,
  });
  host.watchFiles.mockResolvedValueOnce(
    published({
      files: ["README.md", "src/main.ts"],
      truncated: false,
      next: 2,
    }),
  );

  const { result } = renderHook(() => useFollowedFiles(TASK_ID, true), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current).toEqual(["README.md", "src/main.ts"]);
  });
  expect(host.watchFiles.mock.calls[0]?.[0]).toEqual({
    taskId: TASK_ID,
    after: 0,
  });
});

it("reads the list again when the stream breaks, and stops after the second break, saying so", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const gone = new Error("gone");
  host.listFiles.mockResolvedValue({ files: [], truncated: false, next: 1 });
  host.watchFiles.mockRejectedValue(gone);

  renderHook(() => useFollowedFiles(TASK_ID, true), { wrapper });

  await vi.waitFor(() => {
    expect(host.listFiles).toHaveBeenCalledTimes(3);
  });
  expect(host.watchFiles).toHaveBeenCalledTimes(2);
  expect(logged.mock.calls).toEqual([
    ["Verdikt lost the files of the worktree.", gone],
    ["Verdikt lost the files of the worktree.", gone],
    [
      "Verdikt stopped following the files of the worktree until it connects again.",
    ],
  ]);
  logged.mockRestore();
});

it("asks the host for the list again on demand, so a file written since shows", async () => {
  host.listFiles.mockResolvedValue({
    files: ["README.md"],
    truncated: false,
    next: 1,
  });
  const rescanned = Promise.withResolvers<FileList>();
  host.watchFiles.mockResolvedValueOnce(
    (async function* () {
      yield await rescanned.promise;
      await new Promise(() => undefined);
    })(),
  );
  const { result } = renderHook(
    () => ({
      files: useFollowedFiles(TASK_ID, true),
      listAgain: useListWorktreeFilesAgain(TASK_ID),
    }),
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(result.current.files).toEqual(["README.md"]);
  });

  result.current.listAgain();
  await vi.waitFor(() => {
    expect(host.listFiles).toHaveBeenCalledTimes(2);
  });
  rescanned.resolve({
    files: ["README.md", "logo.png"],
    truncated: false,
    next: 2,
  });

  await vi.waitFor(() => {
    expect(result.current.files).toEqual(["README.md", "logo.png"]);
  });
});

it("reads nothing while the worktree is not ready, and stops following once unmounted", async () => {
  renderHook(() => useFollowedFiles(TASK_ID, false), { wrapper });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.listFiles).not.toHaveBeenCalled();
  expect(host.watchFiles).not.toHaveBeenCalled();

  host.listFiles.mockResolvedValue({ files: [], truncated: false, next: 1 });
  host.watchFiles.mockReturnValue(new Promise(() => undefined));
  const { unmount } = renderHook(() => useFollowedFiles(TASK_ID, true), {
    wrapper,
  });
  await vi.waitFor(() => {
    expect(host.watchFiles).toHaveBeenCalledTimes(1);
  });
  const signal = host.watchFiles.mock.calls[0]?.[1]?.signal;

  unmount();

  expect(signal?.aborted).toBe(true);
});

it("checks paths in batches of 500, in order, without empty or overlong paths", async () => {
  const { result } = renderHook(() => useCheckPaths(TASK_ID), { wrapper });
  const paths = [
    "",
    "x".repeat(1025),
    ...Array.from({ length: 1200 }, (_, index) => `src/file-${index}.ts`),
    "logo.png",
    "src/file-0.ts",
  ];

  const checked = await result.current(paths);

  expect(
    host.checkPaths.mock.calls.map(([input]) => input.paths.length),
  ).toEqual([500, 500, 201]);
  expect(host.checkPaths.mock.calls[0]?.[0].taskId).toBe(TASK_ID);
  expect([...checked.keys()].at(0)).toBe("src/file-0.ts");
  expect([...checked.keys()].at(-1)).toBe("logo.png");
  expect(checked.size).toBe(1201);
  expect(checked.get("logo.png")).toBe("other");
  expect(checked.has("")).toBe(false);
});

it("asks the host nothing when no path is worth checking", async () => {
  const { result } = renderHook(() => useCheckPaths(TASK_ID), { wrapper });

  expect(await result.current(["", "x".repeat(1025)])).toEqual(new Map());
  expect(host.checkPaths).not.toHaveBeenCalled();
});

it("keeps what the open member tabs read, without reading it again", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: 10 } },
  });
  const { queryKey } = orpc.team.readDocument.queryOptions({
    input: { taskId: TASK_ID, path: "plan.html" },
  });
  queryClient.setQueryData(queryKey, PAGE);

  const view = renderHook(
    () => {
      useKeepMemberDocuments({ taskId: TASK_ID, paths: ["plan.html"] });
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(queryClient.getQueryData(queryKey)).toEqual(PAGE);
  expect(host.readDocument).not.toHaveBeenCalled();

  view.unmount();
  await vi.waitFor(() => {
    expect(queryClient.getQueryData(queryKey)).toBeUndefined();
  });
});
