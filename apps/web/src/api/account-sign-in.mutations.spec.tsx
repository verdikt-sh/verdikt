import type {
  AccountSignInChange,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  HOME_ACCOUNT,
  overviewOf,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { useAccountSignInRun } from "~/api/account-sign-in.mutations";
import {
  newAccountKeyOf,
  useAccountSignIns,
} from "~/hooks/use-account-sign-ins";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";

const NEW_KEY = newAccountKeyOf("claude");
const NEW = { key: NEW_KEY, agent: "claude" };
const WORK = { key: "work", agent: "claude" };

const LINK = {
  kind: "link",
  url: "https://claude.example.com/authorize?local",
  manualUrl: "https://claude.example.com/authorize?code",
  opened: false,
} as const;

const host = vi.hoisted(() => ({
  add: vi.fn<() => Promise<{ accountId: string }>>(),
  signIn: vi.fn<(input: unknown) => Promise<null>>(),
  cancel: vi.fn<(input: unknown) => Promise<null>>(),
  changes: vi.fn<(input: unknown) => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    agentAccount: {
      add: () => host.add(),
      signIn: (input: unknown) => host.signIn(input),
      cancelSignIn: (input: unknown) => host.cancel(input),
      watchSignIn: (input: unknown) => host.changes(input),
    },
  });
});

let queryClient: QueryClient;

async function* changesOf(changes: readonly AccountSignInChange[]) {
  await Promise.resolve();
  yield* changes;
  await new Promise(() => undefined);
}

function tells(changes: readonly AccountSignInChange[]): void {
  host.changes.mockResolvedValue(changesOf(changes) as never);
}

function open() {
  return renderHook(
    () => ({ run: useAccountSignInRun(), signIns: useAccountSignIns() }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  ).result;
}

beforeEach(() => {
  queryClient = new QueryClient();
  queryClient.setQueryData<AgentAccountOverviewSnapshot>(
    agentAccountsQuery().queryKey,
    { overview: overviewOf({ accounts: [HOME_ACCOUNT] }), next: 1 },
  );
  host.add.mockReset().mockResolvedValue({ accountId: "work" });
  host.signIn.mockReset().mockResolvedValue(null);
  host.cancel.mockReset().mockResolvedValue(null);
  host.changes.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const page = open();
  act(() => {
    page.current.run.cancel(NEW_KEY);
    page.current.run.cancel("work");
  });
  host.cancel.mockClear();
});

it("waits at once, then opens the link a single time", async () => {
  tells([{ kind: "started" }, LINK, LINK]);
  const onLink = vi.fn<(url: string) => void>();
  const page = open();

  act(() => {
    page.current.run.begin(NEW, { onLink });
  });
  expect(page.current.signIns[NEW_KEY]).toEqual({
    accountId: null,
    link: null,
    failure: null,
  });

  await waitFor(() => {
    expect(page.current.signIns[NEW_KEY]).toEqual({
      accountId: "work",
      link: { url: LINK.url, manualUrl: LINK.manualUrl },
      failure: null,
    });
  });
  expect(onLink).toHaveBeenCalledExactlyOnceWith(LINK.url);
});

it("lists the account as soon as the browser signed it in", async () => {
  tells([
    LINK,
    {
      kind: "signed-in",
      accountId: "work",
      email: "robin@acme.example.com",
    },
  ]);
  const onSignedIn = vi.fn<(accountId: string) => void>();
  const page = open();

  act(() => {
    page.current.run.begin(NEW, { onSignedIn });
  });

  await waitFor(() => {
    expect(onSignedIn).toHaveBeenCalledExactlyOnceWith("work");
  });
  expect(page.current.signIns).toEqual({});
  expect(
    queryClient.getQueryData<AgentAccountOverviewSnapshot>(
      agentAccountsQuery().queryKey,
    )?.overview.accounts,
  ).toEqual([HOME_ACCOUNT, { ...WORK_ACCOUNT, plan: null }]);
});

it.each([
  ["exited", "ACCOUNT.SIGN_IN_FAILED"],
  ["timed-out", "ACCOUNT.SIGN_IN_FAILED"],
  ["not-signed-in", "ACCOUNT.SIGN_IN_FAILED"],
  ["already-listed", "ACCOUNT.ALREADY_LISTED"],
  ["other-account", "ACCOUNT.OTHER_SIGNED_IN"],
] as const)("keeps why a sign-in ended: %s", async (reason, code) => {
  tells([{ kind: "failed", reason, email: "robin@example.com" }]);
  const page = open();

  act(() => {
    page.current.run.begin(WORK, {});
  });

  await waitFor(() => {
    expect(page.current.signIns.work?.failure).toEqual({
      code,
      email: "robin@example.com",
    });
  });
  expect(host.signIn).toHaveBeenCalledExactlyOnceWith({ accountId: "work" });
});

it("shows a sign-in the host refused to start as failed", async () => {
  host.add.mockRejectedValue(new Error("no claude"));
  const page = open();

  act(() => {
    page.current.run.begin(NEW, {});
  });

  await waitFor(() => {
    expect(page.current.signIns[NEW_KEY]?.failure?.code).toBe(
      "ACCOUNT.SIGN_IN_FAILED",
    );
  });
});

it("opens nothing when the agent opened the page itself, and keeps its link", async () => {
  tells([{ ...LINK, manualUrl: null, opened: true }]);
  const onLink = vi.fn<(url: string) => void>();
  const page = open();

  act(() => {
    page.current.run.begin(NEW, { onLink });
  });

  await waitFor(() => {
    expect(page.current.signIns[NEW_KEY]?.link).toEqual({
      url: LINK.url,
      manualUrl: null,
    });
  });
  expect(onLink).not.toHaveBeenCalled();
});

it("cancels at once, even before the host named the account", async () => {
  const added = Promise.withResolvers<{ accountId: string }>();
  host.add.mockReturnValue(added.promise);
  const page = open();
  act(() => {
    page.current.run.begin(NEW, {});
  });

  act(() => {
    page.current.run.cancel(NEW_KEY);
  });
  expect(page.current.signIns).toEqual({});
  added.resolve({ accountId: "work" });

  await waitFor(() => {
    expect(host.cancel).toHaveBeenCalledExactlyOnceWith({ accountId: "work" });
  });
  expect(host.changes).not.toHaveBeenCalled();
});

it("dismisses a failed sign-in without a call", async () => {
  tells([{ kind: "failed", reason: "exited", email: null }]);
  const page = open();
  act(() => {
    page.current.run.begin(WORK, {});
  });
  await waitFor(() => {
    expect(page.current.signIns.work?.failure).toBeTruthy();
  });

  act(() => {
    page.current.run.cancel("work");
  });

  expect(page.current.signIns).toEqual({});
  expect(host.cancel).not.toHaveBeenCalled();
});

it("takes up a running sign-in once, without starting another", async () => {
  tells([LINK]);
  const page = open();

  act(() => {
    page.current.run.resume(WORK, "work");
    page.current.run.resume(WORK, "work");
  });

  await waitFor(() => {
    expect(page.current.signIns.work?.link).toBeTruthy();
  });
  expect(host.changes).toHaveBeenCalledOnce();
  expect(host.signIn).not.toHaveBeenCalled();
});
