import type { Agent, AgentModels, Effort, Preferences } from "@repo/sdk";
import type { AgentAccountOverview } from "@repo/sdk/agent-account";
import type { SessionAdditions } from "@repo/sdk/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import {
  CODEX_HOME_ACCOUNT,
  HOME_ACCOUNT,
  overviewOf,
} from "~/__tests__/agent-accounts";
import { AGENTS, CLAUDE, CODEX, CODEX_WITH_ACCOUNTS } from "~/__tests__/agents";
import { preferencesShowing } from "~/__tests__/server-state";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { AgentsContainer } from "~/features/settings/agents.container";

const host = vi.hoisted(() => ({
  accounts: vi.fn<() => AgentAccountOverview>(),
  preferences: vi.fn<() => Promise<Preferences>>(),
  save: vi.fn<(choice: unknown) => Promise<null>>(),
  agentInstruction: vi.fn<() => Promise<{ text: string; lines: number }>>(),
  additions: vi.fn<() => Promise<SessionAdditions>>(),
  agents: [] as Agent[],
  signIn: vi.fn<(agent: string) => Promise<AgentSignIn>>(),
  found: [] as string[],
  efforts: {} as Record<string, Effort[]>,
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () => host.preferences(),
      set: (choice) => host.save(choice),
    },
    agentProvider: {
      list: () => Promise.resolve({ agents: host.agents }),
      find: ({ agent }) =>
        Promise.resolve({
          installation: host.found.includes(agent)
            ? { path: `/usr/local/bin/${agent}`, version: "1.0.0" }
            : null,
        }),
      signIn: ({ agent }) => host.signIn(agent),
      models: ({ agent }) => Promise.resolve(modelsWith(host.efforts[agent])),
    },
    agentAccount: {
      overview: () => Promise.resolve({ overview: host.accounts(), next: 1 }),
    },
    session: {
      agentInstruction: () => host.agentInstruction(),
      additions: () => host.additions(),
    },
  });
});

type AgentSignIn = {
  state: "signed-in" | "signed-out" | "unknown";
  command: string | null;
};

const FIVE: Effort[] = ["low", "medium", "high", "xhigh", "max"];

const TEXT = [
  "You are running inside Verdikt, in the worktree of one task.",
  "",
  "- Fence Markdown that contains fences with four backticks.",
].join("\n");

const ADDITIONS: SessionAdditions = {
  additions: [
    {
      kind: "flow-step",
      parts: [
        { place: "system-prompt", text: "{only when the step returns values}" },
        { place: "first-message", text: "/{skill} {arguments}" },
      ],
    },
    {
      kind: "flow-change",
      parts: [
        {
          place: "first-message",
          text: "You are changing the Verdikt flow /{flow}.",
        },
      ],
    },
    {
      kind: "flow-new",
      parts: [
        {
          place: "first-message",
          text: "You are writing the new Verdikt flow /{flow}.",
        },
      ],
    },
  ],
};

function modelsWith(effortLevels: Effort[] = FIVE): AgentModels {
  return {
    complete: true,
    hooksOff: false,
    models: [
      {
        value: "default",
        displayName: "Default",
        description: null,
        effortLevels,
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
    ],
  };
}

beforeEach(() => {
  host.agents = AGENTS;
  host.found = ["claude"];
  host.signIn
    .mockReset()
    .mockResolvedValue({ state: "signed-in", command: null });
  host.efforts = {};
  host.accounts.mockReset().mockReturnValue(overviewOf());
  host.preferences.mockReset().mockResolvedValue({
    ...preferencesShowing(null),
    effort: "high",
  });
  host.save.mockReset().mockResolvedValue(null);
  host.agentInstruction.mockReset();
  host.agentInstruction.mockResolvedValue({ text: TEXT, lines: 3 });
  host.additions.mockReset();
  host.additions.mockResolvedValue(ADDITIONS);
});

function openAgents(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AgentsContainer />
        <ToasterMount />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

it("offers the efforts of the agent, checks the default one and keeps the one picked", async () => {
  openAgents();

  expect(await screen.findByRole("radio", { name: "High" })).toBeChecked();
  expect(
    screen.getAllByRole("radio").map((radio) => radio.getAttribute("value")),
  ).toEqual(["low", "medium", "high", "xhigh", "max"]);
  await userEvent.click(screen.getByRole("radio", { name: "Extra high" }));

  await waitFor(() => {
    expect(host.save).toHaveBeenCalledWith({ name: "effort", value: "xhigh" });
  });
  expect(screen.getByText("You can change it for each session.")).toBeVisible();
});

it("says a refused effort was not saved, and puts the default one back", async () => {
  host.save.mockRejectedValueOnce(new Error("refused"));
  openAgents();

  await userEvent.click(await screen.findByRole("radio", { name: "Max" }));

  expect(await screen.findByText("Couldn't save your change")).toBeVisible();
  expect(screen.getByRole("radio", { name: "High" })).toBeChecked();
});

it("offers only the efforts the models of an agent have, and shows the nearest one when the default is not among them", async () => {
  host.found = ["codex"];
  host.efforts = { codex: ["low", "medium", "ultra"] };
  openAgents();

  const efforts = await screen.findByRole("radiogroup", {
    name: "Default effort of Codex",
  });
  expect(
    within(efforts)
      .getAllByRole("radio")
      .map((radio) => radio.getAttribute("value")),
  ).toEqual(["low", "medium", "ultra"]);
  expect(within(efforts).getByRole("radio", { name: "Medium" })).toBeChecked();
});

it("asks which agent is the default one only when several are found", async () => {
  openAgents();
  await screen.findByRole("radiogroup", {
    name: "Default effort of Claude Code",
  });

  expect(
    screen.queryByRole("radiogroup", { name: "Default agent" }),
  ).not.toBeInTheDocument();
});

it("keeps the default agent picked among those found", async () => {
  host.found = ["claude", "codex"];
  openAgents();

  const choice = await screen.findByRole("radiogroup", {
    name: "Default agent",
  });
  expect(within(choice).getByRole("radio", { name: "Claude" })).toBeChecked();
  await userEvent.click(within(choice).getByRole("radio", { name: "Codex" }));

  await waitFor(() => {
    expect(host.save).toHaveBeenCalledWith({
      name: "defaultAgent",
      value: "codex",
    });
  });
});

it("lists what is found, and keeps the install command of the others apart", async () => {
  openAgents();

  const others = await screen.findByRole("region", { name: "Add an agent" });
  const found = screen.getByRole("region", { name: "Agents on this device" });
  expect(within(found).getByText("Claude Code")).toBeVisible();
  expect(within(found).queryByText("Codex")).not.toBeInTheDocument();
  expect(within(others).getByText("Codex")).toBeVisible();
  expect(within(others).getByText(CODEX.installCommand)).toBeVisible();
});

it("moves an agent installed since to those found when it looks again", async () => {
  openAgents();
  const others = await screen.findByRole("region", { name: "Add an agent" });
  host.found = ["claude", "codex"];

  await userEvent.click(
    within(others).getByRole("button", { name: "Check again" }),
  );

  expect(
    await screen.findByRole("radiogroup", { name: "Default agent" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Add an agent" }),
  ).not.toBeInTheDocument();
});

it("says no agent is found, and how to install one", async () => {
  host.found = [];
  openAgents();

  expect(await screen.findByText("No coding agent found")).toBeVisible();
  const others = screen.getByRole("region", { name: "Add an agent" });
  expect(within(others).getByText("Claude Code")).toBeVisible();
  expect(within(others).getByText("Codex")).toBeVisible();
});

it("folds the text of every session under its line count, and shows it whole on demand", async () => {
  const user = userEvent.setup();
  openAgents();

  const instructions = screen.getByRole("region", { name: "Instructions" });
  expect(
    await within(instructions).findByText(
      "3 lines, added to the system prompt",
    ),
  ).toBeVisible();
  const read = within(instructions).getByRole("button", {
    name: "Read Every session",
  });
  expect(read).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.queryByRole("region", { name: "Text given to every session" }),
  ).not.toBeInTheDocument();

  await user.click(read);

  const text = screen.getByRole("region", {
    name: "Text given to every session",
  });
  expect(text.tagName).toBe("PRE");
  expect(text).toHaveTextContent(TEXT, { normalizeWhitespace: false });
  expect(
    within(instructions).getByRole("button", { name: "Hide Every session" }),
  ).toHaveAttribute("aria-expanded", "true");
  expect(host.agentInstruction).toHaveBeenCalledTimes(1);
});

it("lists the text added for each type of session, and shows it with its fields marked", async () => {
  const user = userEvent.setup();
  openAgents();

  await user.click(
    await screen.findByRole("button", { name: "Read Flow step" }),
  );
  expect(screen.getByText("Added to the system prompt")).toBeVisible();
  const prompt = screen.getByRole("region", {
    name: "Flow step, sent as the first message",
  });
  expect(prompt).toHaveTextContent("/{skill} {arguments}");
  expect(
    within(prompt)
      .getAllByRole("mark")
      .map((mark) => mark.textContent),
  ).toEqual(["{skill}", "{arguments}"]);

  await user.click(
    screen.getByRole("button", { name: "Read Changing a flow" }),
  );

  expect(
    screen.getByRole("region", {
      name: "Changing a flow, sent as the first message",
    }),
  ).toHaveTextContent("You are changing the Verdikt flow /{flow}.");
  expect(
    screen.getByRole("button", { name: "Read Writing a new flow" }),
  ).toBeVisible();
});

it("shows it is loading until the host answers", () => {
  host.agentInstruction.mockReturnValue(new Promise(() => undefined));
  host.additions.mockReturnValue(new Promise(() => undefined));

  openAgents();

  expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  expect(
    screen.queryByRole("button", { name: /Every session$/u }),
  ).not.toBeInTheDocument();
});

it("says the additions could not be loaded when the host refuses them", async () => {
  host.additions.mockRejectedValue(new Error("down"));

  openAgents();

  expect(
    await screen.findByText("The additions could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Flow step$/u }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/down/u)).not.toBeInTheDocument();
});

it("says the text could not be loaded when the host refuses", async () => {
  host.agentInstruction.mockRejectedValue(new Error("down"));

  openAgents();

  expect(
    await screen.findByText("The text could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Every session$/u }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/down/u)).not.toBeInTheDocument();
});

it("names each installed agent on its own effort, and keeps the one picked for it", async () => {
  host.found = ["claude", "codex"];
  openAgents();

  const codex = await screen.findByRole("radiogroup", {
    name: "Default effort of Codex",
  });
  expect(
    screen.getByRole("radiogroup", { name: "Default effort of Claude Code" }),
  ).toBeVisible();
  await userEvent.click(within(codex).getByRole("radio", { name: "Low" }));

  await waitFor(() => {
    expect(host.save).toHaveBeenCalledOnce();
  });
  expect(host.save).not.toHaveBeenCalledWith({ name: "effort", value: "low" });
});

it("shows neither the effort nor the accounts of an agent that is not installed", async () => {
  host.found = ["codex"];
  host.accounts.mockReturnValue(overviewOf({ accounts: [HOME_ACCOUNT] }));
  openAgents();

  expect(
    await screen.findByRole("radiogroup", { name: "Default effort of Codex" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("radiogroup", { name: "Default effort of Claude Code" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Agent accounts" }),
  ).not.toBeInTheDocument();
});

it("keeps the accounts of a missing agent while several are listed", async () => {
  host.found = ["codex"];
  openAgents();

  expect(
    await screen.findByRole("region", { name: "Agent accounts" }),
  ).toBeVisible();
});

it("says the sign-in once: with the accounts when they tell it, on the line of the agent otherwise", async () => {
  host.agents = [CLAUDE, CODEX_WITH_ACCOUNTS];
  host.found = ["codex"];
  host.accounts.mockReturnValue(overviewOf({ accounts: [CODEX_HOME_ACCOUNT] }));
  openAgents();

  const accounts = await screen.findByRole("region", {
    name: "Agent accounts",
  });
  expect(await within(accounts).findByText("Signed in")).toBeVisible();
  expect(screen.getAllByText("Signed in")).toHaveLength(1);
});

it("keeps how to sign in on the line of an agent whose account tells nothing", async () => {
  host.agents = [CLAUDE, CODEX_WITH_ACCOUNTS];
  host.found = ["codex"];
  host.signIn.mockResolvedValue({
    state: "signed-out",
    command: "codex login",
  });
  host.accounts.mockReturnValue(
    overviewOf({ accounts: [{ ...CODEX_HOME_ACCOUNT, state: "unknown" }] }),
  );
  openAgents();

  expect(await screen.findByText("codex login")).toBeVisible();
});

it("reads the accounts again when the window comes back, only while one is signed out", async () => {
  host.accounts.mockReturnValue(overviewOf({ accounts: [HOME_ACCOUNT] }));
  openAgents();
  await screen.findByRole("region", { name: "Agent accounts" });
  const reads = host.accounts.mock.calls.length;
  fireEvent.focus(window);
  expect(host.accounts).toHaveBeenCalledTimes(reads);
});

it("reads a signed-out account again when the window comes back", async () => {
  host.accounts.mockReturnValue(
    overviewOf({ accounts: [{ ...HOME_ACCOUNT, state: "signed-out" }] }),
  );
  openAgents();
  const accounts = await screen.findByRole("region", {
    name: "Agent accounts",
  });
  expect(await within(accounts).findByText("Signed out")).toBeVisible();
  const reads = host.accounts.mock.calls.length;

  fireEvent.focus(window);

  await waitFor(() => {
    expect(host.accounts).toHaveBeenCalledTimes(reads + 1);
  });
});
