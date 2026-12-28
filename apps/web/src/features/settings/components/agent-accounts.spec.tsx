import { ORPCError } from "@orpc/client";
import type { Agent, Server } from "@repo/sdk";
import type {
  AccountSignInChange,
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { forgetSignIns } from "~/__tests__/account-sign-ins";
import {
  account,
  CODEX_HOME_ACCOUNT,
  HOME_ACCOUNT,
  overviewOf,
  sessionAccount,
  withCodex,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { CLAUDE, CODEX_WITH_ACCOUNTS } from "~/__tests__/agents";
import { CONNECTED_TO_NORTHWIND, NORTHWIND_ID } from "~/__tests__/server-state";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { AgentAccounts } from "~/features/settings/components/agent-accounts";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";

const LINK = {
  kind: "link",
  url: "https://claude.example.com/authorize?local",
  manualUrl: "https://claude.example.com/authorize?code",
  opened: false,
} as const;

const page = vi.hoisted(() => ({
  open: vi.fn<(url: string) => void>(),
  copy: vi.fn<(content: { text: string }) => Promise<boolean>>(),
}));

const host = vi.hoisted(() => ({
  add: vi.fn<(input: unknown) => Promise<{ accountId: string }>>(),
  signIn: vi.fn<(input: unknown) => Promise<null>>(),
  cancel: vi.fn<(input: unknown) => Promise<null>>(),
  code: vi.fn<(input: unknown) => Promise<null>>(),
  remove: vi.fn<(input: unknown) => Promise<null>>(),
  signInChanges: vi.fn<() => Promise<never>>(),
  server: vi.fn<() => Promise<Server>>(),
}));

vi.mock("~/lib/open-outside", () => ({ openOutside: page.open }));

vi.mock("~/lib/clipboard", () => ({ writeClipboard: page.copy }));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    server: { get: () => host.server() },
    agentAccount: {
      add: (input) => host.add(input),
      signIn: (input) => host.signIn(input),
      cancelSignIn: (input) => host.cancel(input),
      enterCode: (input) => host.code(input),
      remove: (input) => host.remove(input),
      watchSignIn: () => host.signInChanges(),
    },
  });
});

function signInTells(changes: readonly AccountSignInChange[]) {
  const more = Promise.withResolvers<AccountSignInChange>();
  async function* told() {
    await Promise.resolve();
    yield* changes;
    yield await more.promise;
    await new Promise(() => undefined);
  }
  host.signInChanges.mockResolvedValue(told() as never);
  return (change: AccountSignInChange) => {
    act(() => {
      more.resolve(change);
    });
  };
}

function show(
  overview: AgentAccountOverview,
  agents: readonly Agent[] = [CLAUDE],
) {
  forgetSignIns(["new claude", "new codex", "own", "work", "globex"]);
  const queryClient = new QueryClient();
  const snapshot: AgentAccountOverviewSnapshot = { overview, next: 1 };
  queryClient.setQueryData(agentAccountsQuery().queryKey, snapshot);
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AgentAccounts agents={agents} />
        <ToasterMount />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function rows(agent = "Claude"): HTMLElement[] {
  return within(
    screen.getByRole("list", { name: `${agent} accounts` }),
  ).getAllByRole("listitem");
}

beforeEach(() => {
  page.open.mockReset();
  page.copy.mockReset().mockResolvedValue(true);
  host.add.mockReset().mockResolvedValue({ accountId: "globex" });
  host.signIn.mockReset().mockResolvedValue(null);
  host.cancel.mockReset().mockResolvedValue(null);
  host.code.mockReset().mockResolvedValue(null);
  host.remove.mockReset().mockResolvedValue(null);
  host.server.mockReset().mockResolvedValue(CONNECTED_TO_NORTHWIND);
});

it("lists the terminal's account first, which cannot be removed, then the others", async () => {
  const user = userEvent.setup();
  show(
    overviewOf({
      accounts: [HOME_ACCOUNT, account({ state: "signed-out" })],
    }),
  );

  const [own, work] = rows();
  expect(own).toHaveTextContent("robin@example.com");
  expect(own).toHaveTextContent("Max · same sign-in as your terminal");
  expect(own).toHaveTextContent("Signed in");
  expect(
    within(own as HTMLElement).getByRole("button", {
      name: /can't be removed from here/u,
    }),
  ).toHaveAttribute("aria-disabled", "true");
  expect(work).toHaveTextContent("Team");
  expect(work).toHaveTextContent("Signed out");
  expect(
    within(work as HTMLElement).getByRole("button", { name: "Sign in again" }),
  ).toBeVisible();

  await user.click(
    screen.getByRole("button", { name: "Actions for robin@acme.example.com" }),
  );
  expect(
    (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
  ).toEqual(["Sign in again", "Remove…"]);
});

it("says nothing of a state it does not know", () => {
  show(
    overviewOf({ accounts: [account({ ...HOME_ACCOUNT, state: "unknown" })] }),
  );

  expect(screen.queryByText(/Signed/u)).not.toBeInTheDocument();
});

it("adds an account through the browser, and never asks which one", async () => {
  const user = userEvent.setup();
  const tell = signInTells([{ kind: "started" }, LINK]);
  show(overviewOf({ accounts: [HOME_ACCOUNT] }));

  await user.click(screen.getByRole("button", { name: "Add account" }));

  const adding = screen.getByRole("group", { name: "New Claude account" });
  expect(within(adding).getByRole("status")).toHaveTextContent(
    "Waiting for the browser",
  );
  expect(screen.getByRole("button", { name: "Add account" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await waitFor(() => {
    expect(page.open).toHaveBeenCalledExactlyOnceWith(LINK.url);
  });

  await user.click(screen.getByRole("button", { name: "Copy the link" }));
  expect(page.copy).toHaveBeenCalledWith({ text: LINK.url, html: null });
  expect(await screen.findByText("Link copied")).toBeVisible();

  tell({
    kind: "signed-in",
    accountId: "globex",
    email: "robin@globex.example.com",
  });
  expect(await screen.findByText("robin@globex.example.com")).toBeVisible();
  expect(
    screen.queryByRole("group", { name: "New Claude account" }),
  ).not.toBeInTheDocument();
  expect(rows()).toHaveLength(2);
});

it("takes the code typed by hand, and then copies the link that gives one", async () => {
  const user = userEvent.setup();
  signInTells([LINK]);
  show(overviewOf({ accounts: [HOME_ACCOUNT] }));
  await user.click(screen.getByRole("button", { name: "Add account" }));
  await user.click(await screen.findByRole("button", { name: "Enter a code" }));
  const field = screen.getByRole("textbox", { name: "Sign-in code" });
  expect(field).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Copy the link" }));
  expect(page.copy).toHaveBeenCalledWith({ text: LINK.manualUrl, html: null });
  await user.type(field, "  abc#def {Enter}");

  expect(host.code).toHaveBeenCalledExactlyOnceWith({
    accountId: "globex",
    code: "abc#def",
  });
});

it("cancels, and gives the focus back to the button that opened it", async () => {
  const user = userEvent.setup();
  signInTells([LINK]);
  show(overviewOf({ accounts: [HOME_ACCOUNT] }));
  const add = screen.getByRole("button", { name: "Add account" });
  await user.click(add);
  await waitFor(() => {
    expect(page.open).toHaveBeenCalledOnce();
  });

  await user.click(screen.getByRole("button", { name: "Cancel" }));

  expect(host.cancel).toHaveBeenCalledExactlyOnceWith({ accountId: "globex" });
  expect(rows()).toHaveLength(1);
  expect(add).toHaveFocus();
});

it.each([
  [
    { kind: "failed", reason: "exited", email: null },
    "The sign-in didn't finish. Nothing was changed.",
  ],
  [
    {
      kind: "failed",
      reason: "already-listed",
      email: "robin@example.com",
    },
    "robin@example.com is already in the list.",
  ],
] as const)(
  "says why the account was not added, and tries again: %o",
  async (change, text) => {
    const user = userEvent.setup();
    signInTells([change]);
    show(overviewOf({ accounts: [HOME_ACCOUNT] }));
    await user.click(screen.getByRole("button", { name: "Add account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(host.add).toHaveBeenCalledTimes(2);
    });
  },
);

it("signs an account in again, and names the wrong one the browser gave", async () => {
  const user = userEvent.setup();
  signInTells([
    {
      kind: "failed",
      reason: "other-account",
      email: "robin@globex.example.com",
    },
  ]);
  show(
    overviewOf({ accounts: [HOME_ACCOUNT, account({ state: "signed-out" })] }),
  );

  await user.click(screen.getByRole("button", { name: "Sign in again" }));

  expect(host.signIn).toHaveBeenCalledExactlyOnceWith({ accountId: "work" });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The browser signed in robin@globex.example.com instead.",
  );
  await user.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.getByText("Signed out")).toBeVisible();
});

it("names the spaces and the running sessions before it removes an account", async () => {
  const user = userEvent.setup();
  show(
    overviewOf({
      accounts: [
        HOME_ACCOUNT,
        WORK_ACCOUNT,
        account({ id: "globex", email: "robin@globex.example.com" }),
      ],
      spaces: { personal: "work", [NORTHWIND_ID]: "work" },
      sessions: [sessionAccount({ accountId: "work" })],
    }),
  );
  await user.click(
    screen.getByRole("button", { name: "Actions for robin@acme.example.com" }),
  );
  await user.click(await screen.findByRole("menuitem", { name: "Remove…" }));

  const dialog = await screen.findByRole("dialog", {
    name: "Remove robin@acme.example.com?",
  });
  await waitFor(() => {
    expect(dialog).toHaveTextContent(
      "Personal and Northwind use it. Verdikt asks for another account at the next start.",
    );
  });
  expect(dialog).toHaveTextContent("1 running session turns off.");
  await user.click(within(dialog).getByRole("button", { name: /^Remove/u }));

  expect(host.remove).toHaveBeenCalledExactlyOnceWith({ accountId: "work" });
  expect(rows()).toHaveLength(2);
});

it("says which account takes over when a single one is left", async () => {
  const user = userEvent.setup();
  show(overviewOf());
  await user.click(
    screen.getByRole("button", { name: "Actions for robin@acme.example.com" }),
  );
  await user.click(await screen.findByRole("menuitem", { name: "Remove…" }));

  await waitFor(() => {
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Northwind uses it. The next sessions start with robin@example.com.",
    );
  });
});

it("says in the dialog why an account a flow step runs on stays", async () => {
  const user = userEvent.setup();
  host.remove.mockRejectedValue(new ORPCError("AGENT_ACCOUNT.PLAYS_FLOW_STEP"));
  show(overviewOf());
  await user.click(
    screen.getByRole("button", { name: "Actions for robin@acme.example.com" }),
  );
  await user.click(await screen.findByRole("menuitem", { name: "Remove…" }));
  await user.click(await screen.findByRole("button", { name: /^Remove/u }));

  const refusal = await screen.findByText(
    "A flow step is running on this account. Remove it once the step ends.",
  );
  const dialog = screen.getByRole("dialog", {
    name: "Remove robin@acme.example.com?",
  });
  expect(dialog).toContainElement(refusal);
  expect(
    within(dialog).getByRole("button", { name: /^Remove/u }),
  ).toBeDisabled();
  expect(
    screen.queryByText("Couldn't save your change"),
  ).not.toBeInTheDocument();
});

it("puts back an account the host would not remove", async () => {
  const user = userEvent.setup();
  host.remove.mockRejectedValue(new Error("refused"));
  show(overviewOf());
  await user.click(
    screen.getByRole("button", { name: "Actions for robin@acme.example.com" }),
  );
  await user.click(await screen.findByRole("menuitem", { name: "Remove…" }));
  await user.click(await screen.findByRole("button", { name: /^Remove/u }));

  expect(await screen.findByText("Couldn't save your change")).toBeVisible();
  expect(rows()).toHaveLength(2);
});

it("lists the accounts of each agent in its own list, under one title", () => {
  show(
    withCodex(overviewOf(), {
      spaces: { personal: CODEX_HOME_ACCOUNT.id },
      accounts: [CODEX_HOME_ACCOUNT],
    }),
    [CLAUDE, CODEX_WITH_ACCOUNTS],
  );

  expect(rows()).toHaveLength(2);
  expect(rows("Codex")).toHaveLength(1);
  expect(rows("Codex")[0]).toHaveTextContent("robin@home.example.com");
  expect(rows("Codex")[0]).toHaveTextContent(/Codex ·/u);
  expect(rows()[0]).toHaveTextContent(/Claude ·/u);
  expect(
    screen.getAllByRole("heading", { name: "Agent accounts" }),
  ).toHaveLength(1);
});

it("asks which agent to add an account of, opens nothing the agent opens itself, and offers no code it does not take", async () => {
  const user = userEvent.setup();
  signInTells([{ ...LINK, manualUrl: null, opened: true }]);
  show(
    withCodex(overviewOf(), {
      spaces: { personal: CODEX_HOME_ACCOUNT.id },
      accounts: [CODEX_HOME_ACCOUNT],
    }),
    [CLAUDE, CODEX_WITH_ACCOUNTS],
  );

  await user.click(screen.getByRole("button", { name: "Add account" }));
  await user.click(await screen.findByRole("menuitem", { name: "Codex" }));

  const adding = await screen.findByRole("group", {
    name: "New Codex account",
  });
  expect(host.add).toHaveBeenCalledExactlyOnceWith({ provider: "codex" });
  await waitFor(() => {
    expect(
      within(adding).getByRole("button", { name: "Copy the link" }),
    ).toBeEnabled();
  });
  expect(page.open).not.toHaveBeenCalled();
  expect(
    within(adding).queryByRole("button", { name: "Enter a code" }),
  ).not.toBeInTheDocument();
  expect(rows()).toHaveLength(2);
  expect(rows("Codex")).toHaveLength(2);
});
