import type {
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  account,
  HOME_ACCOUNT,
  overviewOf,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import {
  useAgentAccounts,
  useAgentAccountsFeed,
} from "~/api/agent-account.queries";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";

const host = vi.hoisted(() => ({
  overview: vi.fn<() => Promise<AgentAccountOverviewSnapshot>>(),
  follow: vi.fn<(...input: unknown[]) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    agentAccount: {
      overview: () => host.overview(),
      watchOverview: (...input: unknown[]) => host.follow(...input),
    },
  } as never);
});

const BEFORE = overviewOf({ accounts: [HOME_ACCOUNT] });

const AFTER = overviewOf({
  accounts: [HOME_ACCOUNT, account({ state: "signed-out" }), WORK_ACCOUNT],
});

async function* told(snapshots: readonly AgentAccountOverviewSnapshot[]) {
  await Promise.resolve();
  yield* snapshots;
  await new Promise(() => undefined);
}

function followFrom(shown: AgentAccountOverviewSnapshot | null) {
  const queryClient = new QueryClient();
  if (shown !== null) {
    queryClient.setQueryData(agentAccountsQuery().queryKey, shown);
  }
  const onOpened = vi.fn<(overview: AgentAccountOverview) => void>();
  const { result } = renderHook(
    () => {
      useAgentAccountsFeed(onOpened);
      return useAgentAccounts();
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  return { result, onOpened };
}

beforeEach(() => {
  host.overview.mockReset().mockReturnValue(new Promise(() => undefined));
  host.follow.mockReset();
});

it("goes on from the overview it shows, and shows each change", async () => {
  host.follow.mockResolvedValue(told([{ overview: AFTER, next: 5 }]));

  const { result, onOpened } = followFrom({ overview: BEFORE, next: 4 });

  await waitFor(() => {
    expect(result.current.overview).toEqual(AFTER);
  });
  expect(host.follow).toHaveBeenCalledExactlyOnceWith(
    { after: 4 },
    expect.anything(),
  );
  expect(onOpened).toHaveBeenCalledExactlyOnceWith(BEFORE);
});

it("tells once which accounts it opened on when it knew none", async () => {
  host.follow.mockResolvedValue(
    told([
      { overview: BEFORE, next: 1 },
      { overview: AFTER, next: 2 },
    ]),
  );

  const { result, onOpened } = followFrom(null);

  await waitFor(() => {
    expect(result.current.overview).toEqual(AFTER);
  });
  expect(onOpened).toHaveBeenCalledExactlyOnceWith(BEFORE);
});
