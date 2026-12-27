import type { AgentAccountOverviewSnapshot } from "@repo/sdk/agent-account";
import type { TerminalExit, TerminalHandle } from "@repo/sdk/terminal-channel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import {
  HOME_ACCOUNT,
  overviewOf,
  sessionAccount,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { useAccountRestarts } from "~/features/terminal/hooks/use-account-restarts";
import {
  useTerminalActions,
  useTerminalEnding,
} from "~/features/terminal/stores/terminal";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost();
});

const LEFT: TerminalExit = { code: 0, signal: null };

function endingHandle(terminalId: string): {
  handle: TerminalHandle;
  exit: () => void;
} {
  const exits = new Set<(exit: TerminalExit) => void>();
  return {
    handle: {
      terminalId,
      input: () => undefined,
      acknowledge: () => undefined,
      setVisible: () => undefined,
      resize: async () => undefined,
      onOutput: () => () => undefined,
      onSnapshot: () => () => undefined,
      onExit(listener) {
        exits.add(listener);
        return () => exits.delete(listener);
      },
      onLost: () => () => undefined,
      close: async () => undefined,
    },
    exit: () => {
      for (const listener of exits) listener(LEFT);
    },
  };
}

function runningOn(
  sessionId: string,
  accountId: string | null,
): AgentAccountOverviewSnapshot {
  return {
    overview: overviewOf({
      sessions:
        accountId === null ? [] : [sessionAccount({ sessionId, accountId })],
    }),
    next: 1,
  };
}

async function endedOn(sessionId: string, accountId: string) {
  const queryClient = new QueryClient();
  const { queryKey } = agentAccountsQuery();
  const show = (shown: string | null): void => {
    act(() => {
      queryClient.setQueryData(queryKey, runningOn(sessionId, shown));
    });
  };
  show(accountId);
  const { result } = renderHook(
    () => {
      useAccountRestarts();
      return {
        actions: useTerminalActions(),
        ending: useTerminalEnding(sessionId),
      };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  const { handle, exit } = endingHandle(`${sessionId}:terminal`);
  await act(async () => {
    await result.current.actions.open(sessionId, async () => handle);
  });
  act(exit);
  expect(result.current.ending).toEqual({ kind: "exited", exit: LEFT });
  return { result, show };
}

it("forgets how the claude of a session ended once the session runs on another account", async () => {
  const { result, show } = await endedOn("restarted", HOME_ACCOUNT.id);

  show(null);
  show(WORK_ACCOUNT.id);

  await waitFor(() => {
    expect(result.current.ending).toBeUndefined();
  });
});

it("keeps how the claude of a session ended while no other account runs it", async () => {
  const { result, show } = await endedOn("left", HOME_ACCOUNT.id);

  show(null);
  show(HOME_ACCOUNT.id);
  await act(async () => {
    await Promise.resolve();
  });

  expect(result.current.ending).toEqual({ kind: "exited", exit: LEFT });
});
