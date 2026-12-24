import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useOpenInDefault, useOpenInTask } from "~/hooks/use-open-in-task";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const ZED = { id: "zed", kind: "editor", name: "Zed", hidden: false } as const;
const FINDER = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: false,
} as const;
const HIDDEN = {
  id: "terminal",
  kind: "terminal",
  name: "Terminal",
  hidden: true,
} as const;

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  openTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: {
      list: () => host.list(),
      openTask: (input: unknown) => host.openTask(input),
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

async function render(taskId: string | null = TASK_ID) {
  const { result } = renderHook(() => useOpenInTask(taskId), { wrapper });
  await waitFor(() => {
    expect(result.current.items).toHaveLength(2);
  });
  return { result };
}

function press(taskId: string | null = TASK_ID) {
  const { result } = renderHook(() => useOpenInDefault(), { wrapper });
  return {
    get current() {
      return (target: "editor" | "finder") => result.current(taskId, target);
    },
  };
}

beforeEach(() => {
  host.list.mockReset();
  host.list.mockResolvedValue({ items: [HIDDEN, ZED, FINDER], detected: true });
  host.openTask.mockReset();
  host.openTask.mockResolvedValue({ shown: "~/Verdikt/fix-login" });
  host.notify.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

describe("useOpenInTask", () => {
  it("lists the items that are not hidden, in order, and which ones carry ⌘ O and ⇧ ⌘ O", async () => {
    const { result } = await render();

    expect(result.current.items).toEqual([ZED, FINDER]);
    expect(result.current.menu).toMatchObject({
      editorShortcutId: "zed",
      finderShortcutId: "finder",
    });
  });

  it("opens the task in the item, without a toast", async () => {
    host.openTask.mockResolvedValue({ shown: "~/Verdikt/fix-login" });
    const { result } = await render();

    act(() => {
      result.current.open(ZED);
    });

    await waitFor(() => {
      expect(host.openTask).toHaveBeenCalled();
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(host.notify).not.toHaveBeenCalled();
    expect(host.openTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      itemId: "zed",
    });
  });

  it("says what the host refused, with the item's name", async () => {
    host.openTask.mockRejectedValue(new ORPCError("OPEN_IN.APP_MISSING"));
    const { result } = await render();

    act(() => {
      result.current.open(ZED);
    });

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("OPEN_IN.APP_MISSING", {
        name: "Zed",
      });
    });
  });

  it("says something unexpected happened when the failure has no code", async () => {
    host.openTask.mockRejectedValue(new Error("boom"));
    const { result } = await render();

    act(() => {
      result.current.open(FINDER);
    });

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("UNEXPECTED", {
        name: "Finder",
      });
    });
  });

  it("opens nothing without a task", async () => {
    const { result } = await render(null);

    act(() => {
      result.current.open(ZED);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(host.openTask).not.toHaveBeenCalled();
  });
});

describe("useOpenInDefault", () => {
  it("opens the task in the first item for the editor, and in Finder for the finder", async () => {
    const result = press();

    await act(() => result.current("editor"));
    await act(() => result.current("finder"));

    expect(host.openTask.mock.calls).toEqual([
      [{ taskId: TASK_ID, itemId: "zed" }],
      [{ taskId: TASK_ID, itemId: "finder" }],
    ]);
    await waitFor(() => {
      expect(host.openTask).toHaveBeenCalled();
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(host.notify).not.toHaveBeenCalled();
  });

  it("waits for the list when it is not read yet", async () => {
    const list = Promise.withResolvers<unknown>();
    host.list.mockReturnValue(list.promise);
    const result = press();

    let pressed: Promise<void> = Promise.resolve();
    act(() => {
      pressed = result.current("editor");
    });
    expect(host.openTask).not.toHaveBeenCalled();
    list.resolve({ items: [ZED, FINDER], detected: true });
    await act(() => pressed);

    expect(host.openTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      itemId: "zed",
    });
  });

  it("reads the list once, and not again on the next press", async () => {
    const result = press();

    await act(() => result.current("editor"));
    await act(() => result.current("editor"));

    expect(host.list).toHaveBeenCalledOnce();
  });

  it("does nothing for the finder when Finder is hidden or already first", async () => {
    host.list.mockResolvedValue({ items: [FINDER, ZED], detected: true });
    const first = press();
    await act(() => first.current("finder"));

    host.list.mockResolvedValue({
      items: [ZED, { ...FINDER, hidden: true }],
      detected: true,
    });
    queryClient.clear();
    const second = press();
    await act(() => second.current("finder"));

    expect(host.openTask).not.toHaveBeenCalled();
  });

  it("says something unexpected happened when the list cannot be read", async () => {
    host.list.mockRejectedValue(new Error("boom"));
    const result = press();

    await act(() => result.current("editor"));

    expect(host.notify).toHaveBeenCalledWith("UNEXPECTED");
    expect(host.openTask).not.toHaveBeenCalled();
  });

  it("does nothing without a task, or without an item", async () => {
    const withoutTask = press(null);
    await act(() => withoutTask.current("editor"));

    host.list.mockResolvedValue({ items: [HIDDEN], detected: true });
    const withoutItem = press();
    await act(() => withoutItem.current("editor"));

    expect(host.openTask).not.toHaveBeenCalled();
  });
});
