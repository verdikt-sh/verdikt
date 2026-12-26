import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useExport } from "~/hooks/use-export";

const EXPORTED = {
  name: "verdikt-export-2026-11-13.zip",
  shownPath: "~/Downloads/verdikt-export-2026-11-13.zip",
};

const host = vi.hoisted(() => ({
  run: vi.fn<() => Promise<unknown>>(),
  reveal: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string) => void>(),
  notifyWithAction: vi.fn<(code: string, options: unknown) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyWithAction: host.notifyWithAction,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    export: {
      run: () => host.run(),
      reveal: (input: unknown) => host.reveal(input),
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

beforeEach(() => {
  vi.clearAllMocks();
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
});

it("shows every placement as pending while one export runs, and runs no second one", async () => {
  const finish = Promise.withResolvers<unknown>();
  host.run.mockReturnValue(finish.promise);
  const footer = renderHook(() => useExport(), { wrapper }).result;
  const settings = renderHook(() => useExport(), { wrapper }).result;

  act(() => {
    footer.current.run();
  });

  await waitFor(() => {
    expect(settings.current.pending).toBe(true);
  });
  expect(footer.current.pending).toBe(true);
  act(() => {
    settings.current.run();
  });
  expect(host.run).toHaveBeenCalledTimes(1);

  act(() => {
    finish.resolve(EXPORTED);
  });
  await waitFor(() => {
    expect(settings.current.pending).toBe(false);
  });
  expect(footer.current.pending).toBe(false);
  expect(host.notifyWithAction).toHaveBeenCalledWith(
    "EXPORT.DONE",
    expect.objectContaining({ values: { file: EXPORTED.shownPath } }),
  );
});

it("says an export that is no longer in Downloads by its code", async () => {
  const { ORPCError } = await import("@orpc/client");
  host.run.mockResolvedValue(EXPORTED);
  host.reveal.mockRejectedValue(
    new ORPCError("EXPORT.NOT_FOUND", { status: 404 }),
  );
  host.notifyWithAction.mockImplementation((_, options) => {
    (options as { onAction: () => void }).onAction();
  });
  const { result } = renderHook(() => useExport(), { wrapper });

  act(() => {
    result.current.run();
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("EXPORT.NOT_FOUND");
  });
  expect(host.reveal).toHaveBeenCalledWith({ name: EXPORTED.name });
});
