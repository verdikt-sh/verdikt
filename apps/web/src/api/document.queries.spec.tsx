import type { Document, DocumentList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useOpenCommentCounts } from "~/api/comment.queries";
import { useDocumentList, useDocumentListReadAt } from "~/api/document.queries";
import { useVariantStep } from "~/api/variant.queries";
import { documentListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  status: { current: "connected" },
  list: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  variantStep: vi.fn<(input: unknown) => Promise<null>>(),
  countOpen: vi.fn<(input: unknown) => Promise<{ counts: [] }>>(),
  watchList:
    vi.fn<
      (
        input: unknown,
        options?: { signal?: AbortSignal },
      ) => Promise<AsyncIterable<unknown>>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    document: {
      list: (input: unknown) => host.list(input),
      watchList: (input: unknown, options?: { signal?: AbortSignal }) =>
        host.watchList(input, options),
    },
    comment: {
      countOpen: (input: unknown) => host.countOpen(input),
      listThreads: () => Promise.resolve({ threads: [] }),
      listUnread: () => Promise.resolve({ threads: [] }),
    },
    variant: { step: (input: unknown) => host.variantStep(input) },
  };
  return {
    hostConnectionStatus: () => host.status.current,
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

let queryClient: QueryClient;

function document(name: string, modifiedAt: string): Document {
  return {
    name,
    path: `.verdikt/tasks/fix-the-login/${name}`,
    kind: "markdown",
    title: name,
    excerpt: "",
    modifiedAt,
    initialPrompt: name === "task.md",
    fingerprint: null,
  };
}

const PROMPT = document("task.md", "2026-11-15T09:00:00.000Z");
const PLAN = document("plan.md", "2026-11-15T10:00:00.000Z");

async function* published(...lists: (readonly Document[])[]) {
  let next = 0;
  for (const documents of lists) {
    next += 1;
    yield await Promise.resolve({ documents, variantDocuments: [], next });
  }
  await new Promise(() => undefined);
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.status.current = "connected";
  host.list.mockReset();
  host.watchList.mockReset();
  host.variantStep.mockReset();
});

it("reads the list, then writes each list the host publishes into it", async () => {
  host.list.mockResolvedValue({ variantDocuments: [], documents: [PROMPT] });
  host.watchList.mockResolvedValueOnce(published([PLAN, PROMPT]));
  host.watchList.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(() => useDocumentList(TASK_ID, true), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current.data).toEqual([PLAN, PROMPT]);
  });
  expect(host.watchList.mock.calls[0]?.[0]).toEqual({
    taskId: TASK_ID,
    after: 0,
  });
});

it("reads what the variants of a step wrote, and the comments a choice may have moved, again when the documents change", async () => {
  host.list.mockResolvedValue({ variantDocuments: [], documents: [PROMPT] });
  host.variantStep.mockResolvedValue(null);
  host.countOpen.mockResolvedValue({ counts: [] });
  const changed = Promise.withResolvers<undefined>();
  host.watchList.mockResolvedValueOnce(
    (async function* () {
      await changed.promise;
      yield { variantDocuments: [], documents: [PLAN, PROMPT], next: 1 };
      await new Promise(() => undefined);
    })(),
  );
  const step = { taskId: TASK_ID, step: ".verdikt/runs/ship-1/try" };

  renderHook(
    () => {
      useDocumentList(TASK_ID, true);
      useVariantStep(step);
      useOpenCommentCounts(TASK_ID);
    },
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(host.variantStep).toHaveBeenCalledOnce();
    expect(host.countOpen).toHaveBeenCalledOnce();
  });
  changed.resolve(undefined);

  await vi.waitFor(() => {
    expect(host.variantStep).toHaveBeenCalledTimes(2);
    expect(host.countOpen).toHaveBeenCalledTimes(2);
  });
});

it("reads the list again when the stream breaks, then follows it once more", async () => {
  host.list.mockResolvedValueOnce({
    variantDocuments: [],
    documents: [PROMPT],
  });
  host.list.mockResolvedValue({
    variantDocuments: [],
    documents: [PROMPT, PLAN],
  });
  host.watchList.mockRejectedValueOnce(new Error("gone"));
  host.watchList.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(() => useDocumentList(TASK_ID, true), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current.data).toEqual([PROMPT, PLAN]);
  });
  expect(host.list).toHaveBeenCalledTimes(2);
  expect(host.watchList).toHaveBeenCalledTimes(2);
});

it("stops after the second broken stream, with the list it read, and says so", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const gone = new Error("gone");
  host.list.mockResolvedValue({ variantDocuments: [], documents: [PROMPT] });
  host.watchList.mockRejectedValue(gone);

  const { result } = renderHook(() => useDocumentList(TASK_ID, true), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalledTimes(3);
  });
  expect(host.watchList).toHaveBeenCalledTimes(2);
  expect(result.current.data).toEqual([PROMPT]);
  expect(logged.mock.calls).toEqual([
    ["Verdikt lost the documents of the task.", gone],
    ["Verdikt lost the documents of the task.", gone],
    [
      "Verdikt stopped following the documents of the task until it connects again.",
    ],
  ]);
  logged.mockRestore();
});

it("follows nothing while the worktree is not ready", async () => {
  renderHook(() => useDocumentList(TASK_ID, false), { wrapper });

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.list).not.toHaveBeenCalled();
  expect(host.watchList).not.toHaveBeenCalled();
});

it("follows nothing while the host is not connected", async () => {
  host.status.current = "reconnecting";
  host.list.mockResolvedValue({ variantDocuments: [], documents: [PROMPT] });

  const { result } = renderHook(() => useDocumentList(TASK_ID, true), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current.data).toEqual([PROMPT]);
  });
  expect(host.watchList).not.toHaveBeenCalled();
});

it("stops following once unmounted", async () => {
  host.list.mockResolvedValue({ variantDocuments: [], documents: [PROMPT] });
  host.watchList.mockReturnValue(new Promise(() => undefined));

  const { unmount } = renderHook(() => useDocumentList(TASK_ID, true), {
    wrapper,
  });
  await vi.waitFor(() => {
    expect(host.watchList).toHaveBeenCalledTimes(1);
  });
  const signal = host.watchList.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);

  unmount();

  expect(signal?.aborted).toBe(true);
  expect(host.watchList).toHaveBeenCalledTimes(1);
});

it("keeps when the list was read until what it watches changes", async () => {
  host.list.mockResolvedValue({ variantDocuments: [], documents: [PROMPT] });
  host.watchList.mockReturnValue(new Promise(() => undefined));
  const { result, rerender } = renderHook(
    ({ read }: { read: unknown }) => ({
      documents: useDocumentList(TASK_ID, true).data,
      readAt: useDocumentListReadAt(TASK_ID, read),
    }),
    { wrapper, initialProps: { read: null as unknown } },
  );
  await vi.waitFor(() => {
    expect(result.current.documents).toEqual([PROMPT]);
  });
  expect(result.current.readAt.getTime()).toBe(0);

  rerender({ read: result.current.documents });
  const at = result.current.readAt.getTime();
  rerender({ read: result.current.documents });

  expect(at).toBe(
    queryClient.getQueryState(documentListQuery(TASK_ID).queryKey)
      ?.dataUpdatedAt,
  );
  expect(result.current.readAt.getTime()).toBe(at);
});
