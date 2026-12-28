import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { CLAUDE } from "~/__tests__/agents";
import {
  useAgentLaunchBlock,
  useAgentLookups,
  useAnyAgentLaunchBlock,
  useAgentModels,
  useDefaultAgent,
} from "~/api/agent.queries";
import { useReportWriterAgent } from "~/api/report-writer.queries";
import { agentModelsQuery, lookForMissingAgents } from "~/lib/agent-queries";

const host = vi.hoisted(() => ({
  find: vi.fn<() => Promise<unknown>>(),
  findCodex: vi.fn<() => Promise<unknown>>(),
  writer: vi.fn<() => Promise<{ agent: string | null }>>(),
  defaultAgent: null as string | null,
  models: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { AGENTS } = await import("~/__tests__/agents");
  const { preferencesShowing } = await import("~/__tests__/server-state");
  const client = {
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: ({ agent }: { agent: string }) =>
        agent === "claude" ? host.find() : host.findCodex(),
      models: (input: unknown) => host.models(input),
    },
    preference: {
      get: () =>
        Promise.resolve({
          ...preferencesShowing(null),
          defaultAgent: host.defaultAgent,
        }),
    },
    problemReport: { writer: () => host.writer() },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

beforeEach(() => {
  host.defaultAgent = null;
  host.find.mockReset();
  host.findCodex.mockReset().mockReturnValue(new Promise(() => undefined));
  host.models.mockReset();
  host.writer.mockReset().mockResolvedValue({ agent: null });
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

function useClaudeLookup(options?: { checkOnMount?: boolean }) {
  const claude = useAgentLookups(options).find(
    ({ agent }) => agent.id === "claude",
  );
  return {
    lookup: claude?.lookup ?? { status: "checking" as const },
    checkAgain: () => claude?.checkAgain(),
  };
}

function launchBlock() {
  return renderHook(() => useAgentLaunchBlock(CLAUDE.id), {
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

it("blocks the agent asked about alone, with its name", async () => {
  host.find.mockResolvedValue(FOUND);
  host.findCodex.mockResolvedValue({ installation: null });
  const { result } = renderHook(
    () => ({
      claude: useAgentLaunchBlock("claude"),
      codex: useAgentLaunchBlock("codex"),
      any: useAnyAgentLaunchBlock(),
    }),
    { wrapper: wrapperOf(newClient()) },
  );

  await waitFor(() => {
    expect(result.current).toEqual({
      claude: null,
      codex: "Needs Codex, which is not installed on this device.",
      any: null,
    });
  });
});

it("blocks everything once no agent is installed, and nothing while one is still looked for", async () => {
  const codex = Promise.withResolvers<unknown>();
  host.find.mockResolvedValue({ installation: null });
  host.findCodex.mockReturnValue(codex.promise);
  const { result } = renderHook(
    () => ({
      claude: useAgentLaunchBlock(CLAUDE.id),
      any: useAnyAgentLaunchBlock(),
    }),
    { wrapper: wrapperOf(newClient()) },
  );
  await waitFor(() => {
    expect(result.current).toEqual({ claude: MISSING_REASON, any: null });
  });

  codex.resolve({ installation: null });

  await waitFor(() => {
    expect(result.current.any).toBe(
      "Needs a coding agent, and none is installed on this device.",
    );
  });
});

it("says an agent this version does not have is not there", async () => {
  const { result } = renderHook(() => useAgentLaunchBlock("gemini"), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current).toBe(
      "This version of Verdikt does not have the agent of this session.",
    );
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
  const { result } = renderHook(() => useAgentLaunchBlock(CLAUDE.id), {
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
  const { result } = renderHook(() => useClaudeLookup(), {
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
  const { result } = renderHook(() => useClaudeLookup(), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current.lookup).toEqual({ status: "missing" });
  });
});

it("says the search failed when it fails, so it can be asked again", async () => {
  host.find.mockRejectedValue(new Error("lost"));
  const { result } = renderHook(() => useClaudeLookup(), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current.lookup).toEqual({ status: "failed" });
  });
});

it("keeps the last answer while a background search runs again", async () => {
  host.find.mockResolvedValueOnce(FOUND);
  const queryClient = newClient();
  const { result } = renderHook(() => useClaudeLookup(), {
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
  const { result: earlier } = renderHook(() => useClaudeLookup(), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(earlier.current.lookup.status).toBe("missing");
  });
  const answer = Promise.withResolvers<unknown>();
  host.find.mockReturnValueOnce(answer.promise);

  const { result } = renderHook(() => useClaudeLookup({ checkOnMount: true }), {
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
  const { result } = renderHook(() => useClaudeLookup(), {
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

it("reads again who writes a report once an agent was looked for again", async () => {
  host.find.mockResolvedValueOnce({ installation: null });
  const { result } = renderHook(
    () => ({ claude: useClaudeLookup(), writer: useReportWriterAgent() }),
    { wrapper: wrapperOf(newClient()) },
  );
  await waitFor(() => {
    expect(result.current.claude.lookup.status).toBe("missing");
    expect(result.current.writer).toBeNull();
  });
  host.find.mockResolvedValueOnce(FOUND);
  host.writer.mockResolvedValue({ agent: "claude" });

  act(() => {
    result.current.claude.checkAgain();
  });

  await waitFor(() => {
    expect(result.current.writer?.id).toBe("claude");
  });
});

it("reuses a known answer, unless asked to look again when it mounts", async () => {
  host.find.mockResolvedValue({ installation: null });
  const queryClient = newClient();
  const { result } = renderHook(() => useClaudeLookup(), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(result.current.lookup.status).toBe("missing");
  });

  renderHook(() => useClaudeLookup(), { wrapper: wrapperOf(queryClient) });
  expect(host.find).toHaveBeenCalledOnce();

  renderHook(() => useClaudeLookup({ checkOnMount: true }), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(host.find).toHaveBeenCalledTimes(2);
  });
});

it.each([
  { chosen: null, claude: true, codex: true, id: "claude" },
  { chosen: "codex", claude: true, codex: true, id: "codex" },
  { chosen: "codex", claude: true, codex: false, id: "claude" },
  { chosen: null, claude: false, codex: true, id: "codex" },
  { chosen: null, claude: false, codex: false, id: "claude" },
])(
  "plays with $id what names no agent when $chosen is chosen, claude there: $claude, codex: $codex",
  async ({ chosen, claude, codex, id }) => {
    host.defaultAgent = chosen;
    host.find.mockResolvedValue(claude ? FOUND : { installation: null });
    host.findCodex.mockResolvedValue(codex ? FOUND : { installation: null });
    const { result } = renderHook(() => useDefaultAgent(), {
      wrapper: wrapperOf(newClient()),
    });

    await waitFor(() => {
      expect(host.findCodex).toHaveBeenCalled();
      expect(result.current).toBe(id);
    });
  },
);

it("finds an agent installed since, and looks only for those not found", async () => {
  host.find.mockResolvedValue({ installation: null });
  host.findCodex.mockResolvedValue(FOUND);
  const queryClient = newClient();
  const { result } = renderHook(
    () => ({ claude: useClaudeLookup(), byDefault: useDefaultAgent() }),
    { wrapper: wrapperOf(queryClient) },
  );
  await waitFor(() => {
    expect(result.current.claude.lookup.status).toBe("missing");
    expect(result.current.byDefault).toBe("codex");
  });
  host.find.mockResolvedValue(FOUND);

  await act(() => lookForMissingAgents(queryClient));

  expect(host.findCodex).toHaveBeenCalledOnce();
  await waitFor(() => {
    expect(result.current.claude.lookup.status).toBe("found");
    expect(result.current.byDefault).toBe("claude");
  });
});

it("reads the models of an agent again once it is installed", async () => {
  host.find.mockResolvedValue({ installation: null });
  host.findCodex.mockResolvedValue(FOUND);
  host.models.mockResolvedValue({
    models: [],
    complete: false,
    hooksOff: false,
  });
  const queryClient = newClient();
  const { result } = renderHook(
    () => ({ claude: useClaudeLookup(), models: useAgentModels("claude") }),
    { wrapper: wrapperOf(queryClient) },
  );
  await waitFor(() => {
    expect(result.current.claude.lookup.status).toBe("missing");
    expect(result.current.models.data?.models).toEqual([]);
  });
  host.find.mockResolvedValue(FOUND);
  host.models.mockResolvedValue({
    models: aliasesNamed("opus"),
    complete: true,
    hooksOff: false,
  });

  await act(() => lookForMissingAgents(queryClient));

  await waitFor(() => {
    expect(result.current.models.data?.models).toHaveLength(1);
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
  complete: false,
  hooksOff: false,
};
const FRESH = {
  models: aliasesNamed("opus", "claude-opus-4-8"),
  complete: true,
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
  const { result } = renderHook(() => useAgentModels(CLAUDE.id), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current.data).toEqual(KEPT);
  });
  expect(host.models.mock.calls).toEqual([
    [{ agent: "claude", fresh: false }],
    [{ agent: "claude", fresh: true }],
  ]);
  fresh.resolve(FRESH);

  await waitFor(() => {
    expect(result.current.data).toEqual(FRESH);
  });
});

it("keeps the kept model list when the fresh read fails", async () => {
  const fresh = Promise.withResolvers<unknown>();
  answersFor(fresh.promise);
  const { result } = renderHook(() => useAgentModels(CLAUDE.id), {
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

  await queryClient.query(agentModelsQuery(CLAUDE.id));
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queryClient.query(agentModelsQuery(CLAUDE.id));

  expect(host.models).toHaveBeenCalledTimes(2);
});
