import type { Preferences } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useSavePreference } from "~/api/preference.mutations";
import { preferencesQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  set: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

const notice = vi.hoisted(() => ({
  saveRefused: vi.fn<(error: unknown, retry: () => void) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    preference: {
      get: () => host.get(),
      set: (input: unknown) => host.set(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const STORED: Preferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "claude",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  currentOrganisation: null,
};

let queryClient: QueryClient;

beforeEach(() => {
  host.get.mockReset();
  host.set.mockReset();
  notice.saveRefused.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(preferencesQuery().queryKey, STORED);
});

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function shownModel(): string | undefined {
  return queryClient.getQueryData<Preferences>(preferencesQuery().queryKey)
    ?.model;
}

function answers() {
  const sonnet = Promise.withResolvers<unknown>();
  const haiku = Promise.withResolvers<unknown>();
  host.set
    .mockReturnValueOnce(sonnet.promise)
    .mockReturnValueOnce(haiku.promise);
  host.get.mockResolvedValue({ ...STORED, model: "haiku" });
  return { sonnet, haiku };
}

it("puts the stored value back and offers to try again when the host refuses the only write", async () => {
  host.set.mockRejectedValue(new Error("refused"));
  host.get.mockResolvedValue(STORED);
  const { result } = renderHook(() => useSavePreference(notice.saveRefused), {
    wrapper,
  });

  act(() => {
    result.current({ name: "model", value: "sonnet" });
  });

  await vi.waitFor(() => {
    expect(notice.saveRefused).toHaveBeenCalledOnce();
  });
  expect(shownModel()).toBe("opus");

  host.set.mockResolvedValue(null);
  act(() => {
    notice.saveRefused.mock.calls[0]?.[1]();
  });
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledTimes(2);
  });
  expect(host.set).toHaveBeenLastCalledWith({ name: "model", value: "sonnet" });
});

it("keeps a later choice the host accepted when it refuses an earlier one, and offers no retry that would overwrite it", async () => {
  const { sonnet, haiku } = answers();
  const { result } = renderHook(() => useSavePreference(notice.saveRefused), {
    wrapper,
  });
  act(() => {
    result.current({ name: "model", value: "sonnet" });
  });
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledOnce();
  });
  act(() => {
    result.current({ name: "model", value: "haiku" });
  });
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledTimes(2);
  });

  await act(async () => {
    sonnet.reject(new Error("refused"));
    await sonnet.promise.catch(() => undefined);
  });
  expect(shownModel()).toBe("haiku");
  await act(async () => {
    haiku.resolve(null);
    await haiku.promise;
  });

  expect(shownModel()).toBe("haiku");
  expect(notice.saveRefused).not.toHaveBeenCalled();
});

it("keeps a later choice the host already accepted when the earlier refusal comes last", async () => {
  const { sonnet, haiku } = answers();
  const { result } = renderHook(() => useSavePreference(notice.saveRefused), {
    wrapper,
  });
  act(() => {
    result.current({ name: "model", value: "sonnet" });
  });
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledOnce();
  });
  act(() => {
    result.current({ name: "model", value: "haiku" });
  });
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledTimes(2);
  });

  await act(async () => {
    haiku.resolve(null);
    await haiku.promise;
  });
  await act(async () => {
    sonnet.reject(new Error("refused"));
    await sonnet.promise.catch(() => undefined);
  });

  expect(shownModel()).toBe("haiku");
  expect(notice.saveRefused).not.toHaveBeenCalled();
});

it("keeps the refused write of another preference apart: its retry is still offered", async () => {
  const theme = Promise.withResolvers<unknown>();
  host.set.mockReturnValueOnce(theme.promise).mockResolvedValueOnce(null);
  host.get.mockResolvedValue({ ...STORED, model: "haiku" });
  const { result } = renderHook(() => useSavePreference(notice.saveRefused), {
    wrapper,
  });
  act(() => {
    result.current({ name: "theme", value: "dark" });
  });
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledOnce();
  });
  act(() => {
    result.current({ name: "model", value: "haiku" });
  });

  await act(async () => {
    theme.reject(new Error("refused"));
    await theme.promise.catch(() => undefined);
  });

  await vi.waitFor(() => {
    expect(notice.saveRefused).toHaveBeenCalledOnce();
  });
  expect(
    queryClient.getQueryData<Preferences>(preferencesQuery().queryKey)?.theme,
  ).toBe("system");
});
