import type { Repo, RepoList } from "@repo/sdk";
import type {
  AgentFileOpened,
  AgentFiles,
  OpenAgentFileInput,
} from "@repo/sdk/repo";
import type { SessionAdditions } from "@repo/sdk/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { AgentInstructionContainer } from "~/features/settings/agent-instruction.container";

const host = vi.hoisted(() => ({
  agentInstruction: vi.fn<() => Promise<{ text: string; lines: number }>>(),
  additions: vi.fn<() => Promise<SessionAdditions>>(),
  repos: vi.fn<() => Promise<RepoList>>(),
  agentFiles: vi.fn<(input: { repoId: string }) => Promise<AgentFiles>>(),
  openAgentFile:
    vi.fn<(input: OpenAgentFileInput) => Promise<AgentFileOpened>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    session: {
      agentInstruction: () => host.agentInstruction(),
      additions: () => host.additions(),
    },
    repo: {
      list: () => host.repos(),
      agentFiles: (input) => host.agentFiles(input),
      openAgentFile: (input) => host.openAgentFile(input),
    },
  });
});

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

const NORTHWIND = "8f14e45f-ceea-467a-9575-4d8a7b3c2e10";
const LEDGER = "c9f0f895-fb98-4b91-a7d2-2d3c5e6f7a81";

const LEDGER_REPO: Repo = {
  id: LEDGER,
  name: "ledger",
  firstName: "ledger",
  root: "/code/ledger",
  startBranch: null,
};

const REPOS: RepoList = {
  repos: [
    {
      id: NORTHWIND,
      name: "northwind-api",
      firstName: "northwind-api",
      root: "/code/northwind-api",
      startBranch: null,
    },
    LEDGER_REPO,
  ],
};

beforeEach(() => {
  host.agentInstruction.mockReset();
  host.agentInstruction.mockResolvedValue({ text: TEXT, lines: 3 });
  host.additions.mockReset();
  host.additions.mockResolvedValue(ADDITIONS);
  host.repos.mockReset();
  host.repos.mockResolvedValue(REPOS);
  host.agentFiles.mockReset();
  host.agentFiles.mockImplementation(({ repoId }) =>
    Promise.resolve({
      files:
        repoId === NORTHWIND
          ? [
              { path: "AGENTS.md", lines: 42 },
              { path: "CLAUDE.md", lines: 1 },
            ]
          : [],
    }),
  );
  host.openAgentFile.mockReset();
  host.openAgentFile.mockResolvedValue({ name: "Zed", shown: "Zed" });
});

function openAgents(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AgentInstructionContainer />
    </QueryClientProvider>,
  );
}

it("says what Verdikt adds and in which order a session reads it", async () => {
  openAgents();

  expect(
    screen.getByRole("heading", { level: 1, name: "Text given to agents" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Verdikt adds text to the sessions it starts. It survives compaction, and your skills and settings stay untouched.",
    ),
  ).toBeInTheDocument();
  expect(
    await screen.findByText(
      "A session reads, in this order: the common text, then the addition for its type, then the project's files.",
    ),
  ).toBeInTheDocument();
});

it("folds the common text under its line count, and shows it whole on demand", async () => {
  const user = userEvent.setup();
  openAgents();

  const common = await screen.findByRole("region", {
    name: "Common to every session",
  });
  expect(within(common).getByText("from Verdikt · 3 lines")).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Text given to agents" }),
  ).not.toBeInTheDocument();

  await user.click(within(common).getByRole("button", { name: "Show" }));

  const text = screen.getByRole("region", { name: "Text given to agents" });
  expect(text.tagName).toBe("PRE");
  expect(text).toHaveTextContent(TEXT, { normalizeWhitespace: false });
  expect(within(common).getByRole("button", { name: "Hide" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(host.agentInstruction).toHaveBeenCalledTimes(1);
});

it("shows the addition of one type of session at a time, its fields marked", async () => {
  const user = userEvent.setup();
  openAgents();

  const section = await screen.findByRole("region", {
    name: "Added for one type of session",
  });
  expect(
    within(section)
      .getAllByRole("tab")
      .map((tab) => tab.textContent),
  ).toEqual(["Flow step", "Change this flow", "New flow"]);
  expect(within(section).getByText("Added for Flow step")).toBeVisible();
  expect(
    within(section).getByText("Appended to the system prompt"),
  ).toBeVisible();
  expect(within(section).getByText("Sent as the first message")).toBeVisible();
  const prompt = within(section).getByRole("region", {
    name: "Flow step, sent as the first message",
  });
  expect(prompt).toHaveTextContent("/{skill} {arguments}");
  expect(
    within(prompt)
      .getAllByRole("mark")
      .map((mark) => mark.textContent),
  ).toEqual(["{skill}", "{arguments}"]);

  await user.click(
    within(section).getByRole("tab", { name: "Change this flow" }),
  );

  expect(within(section).getByText("Added for Change this flow")).toBeVisible();
  expect(
    within(section).queryByText("Appended to the system prompt"),
  ).not.toBeInTheDocument();
  expect(
    within(section).getByRole("region", {
      name: "Change this flow, sent as the first message",
    }),
  ).toHaveTextContent("You are changing the Verdikt flow /{flow}.");
  expect(screen.getByText("from Verdikt · 3 lines")).toBeVisible();
});

it("lists the files the agent reads in the first repo, with their lines", async () => {
  openAgents();

  const project = await screen.findByRole("region", {
    name: "From the project",
  });
  expect(
    within(project).getByText("read by the agent itself, not by Verdikt"),
  ).toBeVisible();
  expect(await within(project).findByText("AGENTS.md")).toBeVisible();
  expect(within(project).getByText("42 lines")).toBeVisible();
  expect(within(project).getByText("CLAUDE.md")).toBeVisible();
  expect(within(project).getByText("1 line")).toBeVisible();
  expect(
    within(project).getByRole("combobox", { name: "Repo" }),
  ).toHaveTextContent("northwind-api");
  expect(host.agentFiles).toHaveBeenCalledWith({ repoId: NORTHWIND });
  expect(
    screen.getByText(
      "Read only. To change what agents read in this project, edit these files.",
    ),
  ).toBeVisible();
});

it("opens a file of the project in the editor", async () => {
  const user = userEvent.setup();
  openAgents();

  const project = await screen.findByRole("region", {
    name: "From the project",
  });
  await user.click(
    await within(project).findByRole("button", {
      name: "Open AGENTS.md in editor",
    }),
  );

  await waitFor(() => {
    expect(host.openAgentFile).toHaveBeenCalledWith({
      repoId: NORTHWIND,
      path: "AGENTS.md",
    });
  });
});

it("says a repo has none of the files agents read", async () => {
  host.repos.mockResolvedValue({ repos: [LEDGER_REPO] });
  openAgents();

  expect(
    await screen.findByText("ledger has no AGENTS.md or CLAUDE.md."),
  ).toBeVisible();
  expect(screen.queryByText(/^Read only\. To change/u)).not.toBeInTheDocument();
});

it("asks for a repo when there is none", async () => {
  host.repos.mockResolvedValue({ repos: [] });
  openAgents();

  expect(
    await screen.findByText("Add a repo to list the files its agents read."),
  ).toBeVisible();
  expect(host.agentFiles).not.toHaveBeenCalled();
});

it("says the files of a repo could not be read when the host refuses", async () => {
  host.agentFiles.mockRejectedValue(new Error("git broke"));
  openAgents();

  expect(
    await screen.findByText("The files of this repo could not be read."),
  ).toBeVisible();
  expect(screen.queryByText(/git broke/u)).not.toBeInTheDocument();
});

it("shows it is loading until the host answers", () => {
  host.agentInstruction.mockReturnValue(new Promise(() => undefined));
  host.additions.mockReturnValue(new Promise(() => undefined));

  openAgents();

  expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  expect(
    screen.queryByRole("region", { name: "Common to every session" }),
  ).not.toBeInTheDocument();
});

it("says the additions could not be loaded when the host refuses them", async () => {
  host.additions.mockRejectedValue(new Error("down"));

  openAgents();

  expect(
    await screen.findByText("The additions could not be loaded."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  expect(screen.queryByText(/down/u)).not.toBeInTheDocument();
});

it("says the text could not be loaded when the host refuses", async () => {
  host.agentInstruction.mockRejectedValue(new Error("down"));

  openAgents();

  expect(
    await screen.findByText("The text could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Common to every session" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/down/u)).not.toBeInTheDocument();
});
