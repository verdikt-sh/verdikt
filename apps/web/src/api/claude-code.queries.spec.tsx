import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  useAgentLaunchBlock,
  useClaudeCode,
  useClaudeModels,
} from "~/api/claude-code.queries";
import { claudeModelsQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  find: vi.fn<() => Promise<unknown>>(),
  models: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    claudeCode: {
      find: () => host.find(),
      models: (input: unknown) => host.models(input),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

beforeEach(() => {
  host.find.mockReset();
  host.models.mockReset();
});

const MISSING_REASON =
  "Needs Claude Code, which is not installed on this device.";

const FOUND = {
  installation: {
    agent: "Claude",
    path: "/opt/homebrew/bin/claude",
    version: "2.4.1",
  },
};

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapperOf(queryClient: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function launchBlock() {
  return renderHook(() => useAgentLaunchBlock(), {
    wrapper: wrapperOf(newClient()),
  });
}

it("blocks nothing while the search has not answered", () => {
  host.find.mockReturnValue(new Promise(() => undefined));

  expect(launchBlock().result.current).toBeNull();
});

it("blocks nothing when Claude Code is installed", async () => {
  host.find.mockResolvedValue({
    installation: {
      agent: "Claude",
      path: "/opt/homebrew/bin/claude",
      version: null,
    },
  });
  const { result } = launchBlock();

  await waitFor(() => {
    expect(host.find).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(result.current).toBeNull();
});

it("blocks agents with its reason when Claude Code is not installed", async () => {
  host.find.mockResolvedValue({ installation: null });
  const { result } = launchBlock();

  await waitFor(() => {
    expect(result.current).toBe(MISSING_REASON);
  });
});

it("blocks nothing when the search fails", async () => {
  host.find.mockRejectedValue(new Error("lost"));
  const { result } = launchBlock();

  await waitFor(() => {
    expect(host.find).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(result.current).toBeNull();
});

it("keeps the block while a background search runs again", async () => {
  host.find.mockResolvedValueOnce({ installation: null });
  const queryClient = newClient();
  const { result } = renderHook(() => useAgentLaunchBlock(), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(result.current).toBe(MISSING_REASON);
  });
  host.find.mockReturnValueOnce(new Promise(() => undefined));

  act(() => {
    void queryClient.invalidateQueries();
  });

  await waitFor(() => {
    expect(host.find).toHaveBeenCalledTimes(2);
  });
  expect(result.current).toBe(MISSING_REASON);
});

it("says the search is under way until it answers, then what it found", async () => {
  host.find.mockResolvedValue(FOUND);
  const { result } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(newClient()),
  });

  expect(result.current.lookup).toEqual({ status: "checking" });
  await waitFor(() => {
    expect(result.current.lookup).toEqual({
      status: "found",
      installation: FOUND.installation,
    });
  });
});

it("says Claude Code is missing when the search finds nothing", async () => {
  host.find.mockResolvedValue({ installation: null });
  const { result } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current.lookup).toEqual({ status: "missing" });
  });
});

it("says the search failed when it fails, so it can be asked again", async () => {
  host.find.mockRejectedValue(new Error("lost"));
  const { result } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current.lookup).toEqual({ status: "failed" });
  });
});

it("keeps the last answer while a background search runs again", async () => {
  host.find.mockResolvedValueOnce(FOUND);
  const queryClient = newClient();
  const { result } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(result.current.lookup.status).toBe("found");
  });
  host.find.mockReturnValueOnce(new Promise(() => undefined));

  act(() => {
    void queryClient.invalidateQueries();
  });

  await waitFor(() => {
    expect(host.find).toHaveBeenCalledTimes(2);
  });
  expect(result.current.lookup.status).toBe("found");
});

it("says the search is under way when it looks again as it mounts", async () => {
  host.find.mockResolvedValueOnce({ installation: null });
  const queryClient = newClient();
  const { result: earlier } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(earlier.current.lookup.status).toBe("missing");
  });
  const answer = Promise.withResolvers<unknown>();
  host.find.mockReturnValueOnce(answer.promise);

  const { result } = renderHook(() => useClaudeCode({ checkOnMount: true }), {
    wrapper: wrapperOf(queryClient),
  });

  expect(result.current.lookup).toEqual({ status: "checking" });
  answer.resolve(FOUND);
  await waitFor(() => {
    expect(result.current.lookup.status).toBe("found");
  });
});

it("checks again on demand, saying so while it looks", async () => {
  host.find.mockResolvedValueOnce({ installation: null });
  const { result } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(newClient()),
  });
  await waitFor(() => {
    expect(result.current.lookup).toEqual({ status: "missing" });
  });
  const answer = Promise.withResolvers<unknown>();
  host.find.mockReturnValueOnce(answer.promise);

  act(() => {
    result.current.checkAgain();
  });

  await waitFor(() => {
    expect(result.current.lookup).toEqual({ status: "checking" });
  });
  answer.resolve(FOUND);
  await waitFor(() => {
    expect(result.current.lookup.status).toBe("found");
  });
});

it("reuses a known answer, unless asked to look again when it mounts", async () => {
  host.find.mockResolvedValue({ installation: null });
  const queryClient = newClient();
  const { result } = renderHook(() => useClaudeCode(), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(result.current.lookup.status).toBe("missing");
  });

  renderHook(() => useClaudeCode(), { wrapper: wrapperOf(queryClient) });
  expect(host.find).toHaveBeenCalledOnce();

  renderHook(() => useClaudeCode({ checkOnMount: true }), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(host.find).toHaveBeenCalledTimes(2);
  });
});

function aliasesNamed(...values: string[]) {
  return values.map((value) => ({
    value,
    displayName: value,
    description: null,
    effortLevels: [],
    supportsFastMode: false,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
  }));
}

const KEPT = {
  models: aliasesNamed("opus"),
  source: "aliases",
  hooksOff: false,
};
const FRESH = {
  models: aliasesNamed("opus", "claude-opus-4-8"),
  source: "claude-code",
  hooksOff: false,
};

function answersFor(fresh: Promise<unknown>): void {
  host.models.mockImplementation((input) =>
    Reflect.get(Object(input), "fresh") === true
      ? fresh
      : Promise.resolve(KEPT),
  );
}

it("shows the kept model list at once, with its source, then the fresh one Claude Code gives", async () => {
  const fresh = Promise.withResolvers<unknown>();
  answersFor(fresh.promise);
  const { result } = renderHook(() => useClaudeModels(), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current.data).toEqual(KEPT);
  });
  expect(host.models.mock.calls).toEqual([
    [{ fresh: false }],
    [{ fresh: true }],
  ]);
  fresh.resolve(FRESH);

  await waitFor(() => {
    expect(result.current.data).toEqual(FRESH);
  });
});

it("keeps the kept model list when the fresh read fails", async () => {
  const fresh = Promise.withResolvers<unknown>();
  answersFor(fresh.promise);
  const { result } = renderHook(() => useClaudeModels(), {
    wrapper: wrapperOf(newClient()),
  });
  await waitFor(() => {
    expect(result.current.data).toEqual(KEPT);
  });

  fresh.reject(new Error("lost"));
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(result.current.data).toEqual(KEPT);
  expect(result.current.isError).toBe(false);
});

it("never asks Claude Code again on a later navigation, even with no screen showing the list", async () => {
  answersFor(Promise.resolve(FRESH));
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  await queryClient.query(claudeModelsQuery());
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queryClient.query(claudeModelsQuery());

  expect(host.models).toHaveBeenCalledTimes(2);
});
