import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useInstalledAgents } from "~/api/agent.queries";
import { useAgentDetection } from "~/hooks/use-agent-detection";

const find = vi.hoisted(() =>
  vi.fn<(input: { agent: string }) => Promise<unknown>>(),
);

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    agentProvider: { find: (input) => find(input) as never },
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

it("finds an agent installed since when the window gets the focus, without asking again for those found", async () => {
  const { result } = renderHook(
    () => {
      useAgentDetection();
      return useInstalledAgents();
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(result.current.missing.map(({ id }) => id)).toEqual(["codex"]);
  });
  finding(["claude", "codex"]);

  act(() => {
    window.dispatchEvent(new Event("focus"));
  });

  await waitFor(() => {
    expect(result.current.found.map(({ id }) => id)).toEqual([
      "claude",
      "codex",
    ]);
  });
  expect(find.mock.calls).toEqual([[{ agent: "codex" }]]);
});
