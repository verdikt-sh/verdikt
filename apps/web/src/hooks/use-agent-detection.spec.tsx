import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { CODEX } from "~/__tests__/agents";
import {
  type LookedUpAgent,
  useAgentSignIn,
  useInstalledAgents,
} from "~/api/agent.queries";
import { useAgentDetection } from "~/hooks/use-agent-detection";

const find = vi.hoisted(() =>
  vi.fn<(input: { agent: string }) => Promise<unknown>>(),
);
const signIn = vi.hoisted(() => vi.fn<() => Promise<unknown>>());

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    agentProvider: {
      find: (input) => find(input) as never,
      signIn: () => signIn() as never,
    },
  });
});

function finding(found: readonly string[]): void {
  find.mockReset().mockImplementation(({ agent }) =>
    Promise.resolve({
      installation: found.includes(agent)
        ? { path: `/usr/local/bin/${agent}`, version: "1.0.0" }
        : null,
    }),
  );
}

beforeEach(() => {
  finding(["claude"]);
});

function wrapper({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function comeBack(): void {
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
}

it("finds an agent installed since when the window gets the focus, without asking again for those found", async () => {
  const { result } = renderHook(
    () => {
      useAgentDetection();
      return useInstalledAgents();
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current.missing.map(({ id }) => id)).toEqual(["codex"]);
  });
  finding(["claude", "codex"]);

  comeBack();

  await waitFor(() => {
    expect(result.current.found.map(({ id }) => id)).toEqual([
      "claude",
      "codex",
    ]);
  });
  expect(find.mock.calls).toEqual([[{ agent: "codex" }]]);
});

it("sees that the user signed in to an agent meanwhile", async () => {
  signIn.mockResolvedValue({ state: "signed-out", command: "codex login" });
  const looked: LookedUpAgent = {
    agent: CODEX,
    lookup: {
      status: "found",
      installation: { path: "/usr/local/bin/codex", version: "1.0.0" },
    },
    checkAgain: () => undefined,
  };
  const { result } = renderHook(
    () => {
      useAgentDetection();
      useInstalledAgents();
      return useAgentSignIn(looked).data?.state;
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current).toBe("signed-out");
  });
  signIn.mockResolvedValue({ state: "signed-in", command: null });

  comeBack();

  await waitFor(() => {
    expect(result.current).toBe("signed-in");
  });
  const asked = signIn.mock.calls.length;
  comeBack();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(signIn).toHaveBeenCalledTimes(asked);
});
