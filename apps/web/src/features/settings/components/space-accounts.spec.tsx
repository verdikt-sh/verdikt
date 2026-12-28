import type { Agent, Server } from "@repo/sdk";
import type {
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
  SpaceChangeFacts,
} from "@repo/sdk/agent-account";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import {
  account,
  CODEX_HOME_ACCOUNT,
  CODEX_WORK_ACCOUNT,
  HOME_ACCOUNT,
  overviewOf,
  withCodex,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { CLAUDE, CODEX_WITH_ACCOUNTS } from "~/__tests__/agents";
import { CONNECTED_TO_NORTHWIND, NORTHWIND_ID } from "~/__tests__/server-state";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { SpaceAccounts } from "~/features/settings/components/space-accounts";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";

const host = vi.hoisted(() => ({
  agents: [] as Agent[],
  facts: vi.fn<(input: unknown) => Promise<SpaceChangeFacts>>(),
  change: vi.fn<(input: unknown) => Promise<null>>(),
  server: vi.fn<() => Promise<Server>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    agentProvider: { list: () => Promise.resolve({ agents: host.agents }) },
    server: { get: () => host.server() },
    agentAccount: {
      changeFacts: (input) => host.facts(input),
      changeSpaceAccount: (input) => host.change(input),
    },
  });
});

function show(
  overview: AgentAccountOverview,
  agents: readonly Agent[] = [CLAUDE],
) {
  const queryClient = new QueryClient();
  const snapshot: AgentAccountOverviewSnapshot = { overview, next: 1 };
  queryClient.setQueryData(agentAccountsQuery().queryKey, snapshot);
  render(
    <QueryClientProvider client={queryClient}>
      <SpaceAccounts agents={agents} />
      <ToasterMount />
    </QueryClientProvider>,
  );
}

function accountOf(space: string, email: string): HTMLElement {
  return screen.getByRole("combobox", {
    name: `Claude account of ${space}: ${email}`,
  });
}

async function pickForNorthwind(): Promise<void> {
  const user = userEvent.setup();
  const select = await screen.findByRole("combobox", { name: /Northwind/u });
  select.focus();
  await user.keyboard("{Enter}");
  await user.click(
    await screen.findByRole("option", { name: /robin@example\.com/u }),
  );
}

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  host.agents = [CLAUDE, CODEX_WITH_ACCOUNTS];
  host.facts
    .mockReset()
    .mockResolvedValue({ running: 0, interrupted: 0, inFlowRuns: 0 });
  host.change.mockReset().mockResolvedValue(null);
  host.server.mockReset().mockResolvedValue(CONNECTED_TO_NORTHWIND);
});

it("shows nothing with a single account", () => {
  show(overviewOf({ accounts: [HOME_ACCOUNT, account({ email: null })] }));

  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("shows the account of each space, and none preselected where none is chosen", async () => {
  show(
    overviewOf({
      spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: null },
    }),
  );

  expect(accountOf("Personal", "robin@example.com")).toBeVisible();
  expect(
    await screen.findByRole("combobox", {
      name: "Claude account of Northwind: none yet",
    }),
  ).toHaveTextContent("Choose an account…");
});

it("says in the name of the control that the account of a space is signed out", async () => {
  show(
    overviewOf({ accounts: [HOME_ACCOUNT, account({ state: "signed-out" })] }),
  );

  expect(
    await screen.findByRole("combobox", {
      name: "Claude account of Northwind: robin@acme.example.com, signed out",
    }),
  ).toBeVisible();
});

it("changes at once when nothing runs", async () => {
  show(overviewOf());

  await pickForNorthwind();

  await waitFor(() => {
    expect(host.change).toHaveBeenCalledExactlyOnceWith({
      spaceId: NORTHWIND_ID,
      accountId: HOME_ACCOUNT.id,
      running: "keep",
    });
  });
  expect(accountOf("Northwind", "robin@example.com")).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks what the running sessions do, with what it would interrupt and what it leaves out", async () => {
  const user = userEvent.setup();
  host.facts.mockResolvedValue({ running: 4, interrupted: 2, inFlowRuns: 1 });
  show(overviewOf());

  await pickForNorthwind();

  const dialog = await screen.findByRole("dialog", {
    name: "Use robin@example.com in Northwind?",
  });
  expect(dialog).toHaveTextContent(
    "3 sessions are running on the previous account.",
  );
  expect(
    within(dialog)
      .getAllByRole("radio")
      .map((radio) => radio.textContent),
  ).toEqual([
    "Keep them runningThey switch at their next start.",
    "Restart them nowThey resume their conversation. 2 replies are interrupted.",
    "Decide in each sessionEach one asks when you open it.",
  ]);
  expect(
    within(dialog).getByRole("radio", { name: "Keep them running" }),
  ).toBeChecked();
  expect(dialog).toHaveTextContent(
    "1 session in a flow switches at its next start.",
  );
  await user.click(
    within(dialog).getByRole("radio", { name: "Restart them now" }),
  );
  expect(host.change).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: /^Change/u }));

  expect(host.change).toHaveBeenCalledExactlyOnceWith({
    spaceId: NORTHWIND_ID,
    accountId: HOME_ACCOUNT.id,
    running: "restart",
  });
});

it("speaks of one session when a single one runs", async () => {
  host.facts.mockResolvedValue({ running: 1, interrupted: 1, inFlowRuns: 0 });
  show(overviewOf());

  await pickForNorthwind();

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(
    "1 session is running on the previous account.",
  );
  expect(
    within(dialog)
      .getAllByRole("radio")
      .map((radio) => radio.textContent),
  ).toEqual([
    "Keep it runningIt switches at its next start.",
    "Restart it nowIt resumes its conversation. 1 reply is interrupted.",
    "Decide in the sessionIt asks when you open it.",
  ]);
});

it("keeps the previous account when the question is cancelled", async () => {
  const user = userEvent.setup();
  host.facts.mockResolvedValue({ running: 1, interrupted: 0, inFlowRuns: 0 });
  show(overviewOf());
  await pickForNorthwind();
  await screen.findByRole("dialog");

  await user.click(screen.getByRole("button", { name: "Cancel" }));

  expect(host.change).not.toHaveBeenCalled();
  await waitFor(() => {
    expect(accountOf("Northwind", WORK_ACCOUNT.email ?? "")).toBeVisible();
  });
});

it("asks nothing when only flow sessions run, and says when they switch", async () => {
  host.facts.mockResolvedValue({ running: 2, interrupted: 0, inFlowRuns: 2 });
  show(overviewOf());

  await pickForNorthwind();

  expect(
    await screen.findByText("Northwind now uses robin@example.com"),
  ).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.change).toHaveBeenCalledOnce();
});

it("puts the previous account back when the host refuses", async () => {
  host.change.mockRejectedValue(new Error("refused"));
  show(overviewOf());

  await pickForNorthwind();

  expect(await screen.findByText("Couldn't save your change")).toBeVisible();
  expect(accountOf("Northwind", "robin@acme.example.com")).toBeVisible();
});

it("gives a space one account per agent that has several, on one line", async () => {
  const overview = withCodex(overviewOf(), {
    spaces: {
      personal: CODEX_HOME_ACCOUNT.id,
      [NORTHWIND_ID]: CODEX_WORK_ACCOUNT.id,
    },
  });
  show(overview, [CLAUDE, CODEX_WITH_ACCOUNTS]);

  const northwind = await screen.findByRole("combobox", {
    name: "Codex account of Northwind: robin@codex.example.com",
  });
  expect(accountOf("Northwind", "robin@acme.example.com")).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);

  const user = userEvent.setup();
  northwind.focus();
  await user.keyboard("{Enter}");
  expect(await screen.findAllByRole("option")).toHaveLength(2);
  await user.click(
    screen.getByRole("option", { name: /robin@home\.example\.com/u }),
  );

  await waitFor(() => {
    expect(host.change).toHaveBeenCalledExactlyOnceWith({
      spaceId: NORTHWIND_ID,
      accountId: CODEX_HOME_ACCOUNT.id,
      running: "keep",
    });
  });
  expect(accountOf("Northwind", "robin@acme.example.com")).toBeVisible();
});

it("leaves out an agent with a single account", async () => {
  show(
    withCodex(overviewOf(), {
      spaces: { personal: CODEX_HOME_ACCOUNT.id },
      accounts: [CODEX_HOME_ACCOUNT],
    }),
    [CLAUDE, CODEX_WITH_ACCOUNTS],
  );

  await screen.findByRole("combobox", { name: /Claude account of Northwind/u });
  expect(
    screen.queryByRole("combobox", { name: /Codex/u }),
  ).not.toBeInTheDocument();
});
