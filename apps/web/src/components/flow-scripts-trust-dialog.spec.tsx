import type { StartCheck, StartQuestion } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { flowTrust, startTool, startTools } from "~/__tests__/tools";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { MESSAGES } from "~/lib/messages";

const host = vi.hoisted(() => ({
  set: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flowSecret: {
      set: host.set,
      list: () =>
        Promise.resolve({
          place: "keychain",
          fileOffered: false,
          file: "",
          unreadable: false,
          kept: [],
          shell: [],
          flows: [],
          shortest: 8,
        }),
    },
  } as never);
});

let clock = 0;

const CHECK_SCRIPT = "#!/bin/sh\njq --version\n";

function question(over: Partial<StartQuestion> = {}): StartQuestion {
  return {
    role: "flow",
    level: "project",
    root: "/code/platform",
    script: "scripts/check.sh",
    reason: "new",
    fingerprint: "abc",
    content: CHECK_SCRIPT,
    diff: null,
    ...over,
  };
}

beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  host.set.mockReset();
  host.set.mockResolvedValue({ state: "set", refusal: null });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});

afterEach(() => {
  vi.restoreAllMocks();
});

type CheckOf = Omit<StartCheck, "signIns" | "tools" | "flowTrusts"> &
  Partial<Pick<StartCheck, "signIns" | "tools" | "flowTrusts">>;

async function open(
  given: CheckOf,
  {
    signingIn = null,
    about = "start",
    changedMeanwhile = false,
  }: {
    signingIn?: string | null;
    about?: "start" | "test";
    changedMeanwhile?: boolean;
  } = {},
) {
  const check: StartCheck = {
    signIns: [],
    tools: null,
    flowTrusts: [],
    ...given,
  };
  const onTrust = vi.fn();
  const onCancel = vi.fn();
  const onSignIn = vi.fn();
  const onStartWithoutTools = vi.fn();
  const onAskForTools = vi.fn();
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <FlowScriptsTrustDialog
          check={check}
          about={about}
          changedMeanwhile={changedMeanwhile}
          onTrust={onTrust}
          onStartWithoutTools={onStartWithoutTools}
          onAskForTools={onAskForTools}
          onCancel={onCancel}
          onSignIn={onSignIn}
          signingIn={signingIn}
        />
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog");
  return { onTrust, onCancel, onSignIn, onStartWithoutTools, onAskForTools };
}

it("lists every script of the flow it has not run yet, with its place and its whole text", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [
      question(),
      question({ level: "organisation", script: "scripts/ship.sh" }),
    ],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Run the 2 scripts of this flow?");
  expect(dialog).toHaveTextContent(
    "Each script runs as you, with the network.",
  );
  expect(dialog).toHaveTextContent("scripts/check.sh");
  expect(dialog).toHaveTextContent("project, new");
  expect(dialog).toHaveTextContent("scripts/ship.sh");
  expect(dialog).toHaveTextContent("earlier flow, new");
  expect(
    await screen.findAllByText("jq --version", { exact: false }),
  ).toHaveLength(2);
});

it("says launch.sh prepares the worktree, first among the scripts of the task", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [
      question({ role: "launch", script: ".verdikt/launch.sh" }),
      question(),
    ],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Run the 2 scripts of this task?");
  expect(dialog).toHaveTextContent(
    /launch\.sh\s*project, new · prepares the worktree.*scripts\/check\.sh/su,
  );
});

it("says a server comes from the user's own file", async () => {
  await open({
    flow: "read",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [
      question({ level: "personal", script: "~/.verdikt/mcp.yaml#notes" }),
    ],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("~/.verdikt/mcp.yaml#notes");
  expect(dialog).toHaveTextContent("personal, new");
});

it("shows what changed in a new version of a script of an older run", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [
      question({
        level: "organisation",
        reason: "changed",
        diff: {
          added: 1,
          removed: 1,
          lines: [
            { change: "same", before: 1, after: 1, text: "#!/bin/sh" },
            { change: "removed", before: 2, after: null, text: "exit 1" },
            { change: "added", before: null, after: 2, text: "jq --version" },
          ],
        },
      }),
    ],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Run the script of this flow?");
  expect(dialog).toHaveTextContent("earlier flow, changed");
  expect(dialog).toHaveTextContent("+1 −1");
  expect(
    screen.getByRole("region", { name: "Changes to scripts/check.sh" }),
  ).toHaveTextContent("exit 1");
});

it("puts the focus on Cancel, which starts nothing", async () => {
  const { onCancel, onTrust } = await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [question()],
  });

  const cancel = screen.getByRole("button", { name: "Cancel" });
  expect(cancel).toHaveFocus();
  fireEvent.click(cancel);

  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onTrust).not.toHaveBeenCalled();
});

it("cancels on Esc, and trusts on ⌘↵ or Trust and start", async () => {
  const { onCancel, onTrust } = await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [question()],
  });

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  fireEvent.click(screen.getByRole("button", { name: /Trust and start/u }));

  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onTrust).toHaveBeenCalledTimes(2);
});

it("names the missing commands and offers no way to start", async () => {
  const { onTrust } = await open({
    flow: "ship-compare",
    refused: null,
    missing: ["jq", "yq"],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent(
    "This flow requires commands Verdikt cannot find",
  );
  expect(dialog).toHaveTextContent(
    "Install what is missing where your agents find it, then start the flow again.",
  );
  expect(
    screen.getByRole("list", { name: "Missing commands" }),
  ).toHaveTextContent("jqyq");
  expect(
    screen.queryByRole("button", { name: /Trust and start/u }),
  ).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  expect(onTrust).not.toHaveBeenCalled();
});

it("names the missing agents and the missing commands together", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: ["jq"],
    missingAgents: [
      {
        id: "codex",
        label: "Codex",
        installCommand: "npm install -g @openai/codex",
      },
    ],
    flowTrusts: [],
    secrets: [],
    questions: [],
  });

  expect(
    screen.getByRole("list", { name: "Missing agents" }),
  ).toHaveTextContent("Codex");
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Install what is missing where your agents find it, then start the flow again.",
  );
  expect(
    screen.getByRole("list", { name: "Missing commands" }),
  ).toHaveTextContent("jq");
});

it("says why a flow cannot start as it is, and offers no way to start", async () => {
  const { onTrust } = await open({
    flow: "ship-compare",
    refused: "/ship needs its issue: type it after /ship.",
    missing: ["jq"],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("This flow cannot start as it is");
  expect(dialog).toHaveTextContent(
    "/ship needs its issue: type it after /ship.",
  );
  expect(dialog).not.toHaveTextContent("jq");
  expect(
    screen.queryByRole("button", { name: /Trust and start/u }),
  ).not.toBeInTheDocument();
  expect(onTrust).not.toHaveBeenCalled();
});

it("names the secrets of a flow when one cannot be read, and offers no way to start", async () => {
  const { onTrust, onCancel } = await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [
      { name: "GITHUB_TOKEN", found: "shell", ready: true },
      { name: "SLACK_BOT_TOKEN", found: "device", ready: true },
      { name: "NPM_TOKEN", found: "missing", ready: false },
      { name: "SENTRY_TOKEN", found: "limited", ready: false },
      { name: "SONAR_TOKEN", found: "unreadable", ready: false },
    ],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("/ship-compare needs 3 secrets");
  expect(dialog).toHaveTextContent(MESSAGES["FLOW_START.SECRETS"].detail);
  const rows = screen.getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "GITHUB_TOKENshell",
    "SLACK_BOT_TOKENthis Mac",
    "NPM_TOKENmissingAdd",
    "SENTRY_TOKENother flows onlyAdd",
    "SONAR_TOKENunreadableAdd",
  ]);
  expect(
    screen.queryByRole("button", { name: /start/u }),
  ).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  expect(onTrust).not.toHaveBeenCalled();

  const add = screen.getByRole("link", { name: "Add NPM_TOKEN" });
  expect(add).toHaveAttribute("href", "/settings/secrets");
  fireEvent.click(add);
  expect(onCancel).toHaveBeenCalledTimes(1);
});

const NEEDS_TOKEN: CheckOf = {
  flow: "t06-secrets",
  refused: null,
  missing: [],
  missingAgents: [],
  flowTrusts: [],
  secrets: [{ name: "PLAYGROUND_TOKEN", found: "missing", ready: false }],
  questions: [],
};

it("asks for a missing secret in place, hidden and focused, then saves it and starts", async () => {
  const { onTrust } = await open(NEEDS_TOKEN);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("/t06-secrets needs a secret");
  expect(dialog).toHaveTextContent(
    "Paste it once: next runs find it. Change it any time in Settings › Secrets.",
  );
  const field = screen.getByLabelText("PLAYGROUND_TOKEN");
  expect(field).toHaveFocus();
  expect(field).toHaveAttribute("type", "password");

  fireEvent.change(field, { target: { value: "long enough" } });
  fireEvent.keyDown(field, { key: "Enter", code: "Enter", metaKey: true });

  await vi.waitFor(() => {
    expect(onTrust).toHaveBeenCalledOnce();
  });
  expect(host.set).toHaveBeenCalledExactlyOnceWith({
    from: { space: null },
    name: "PLAYGROUND_TOKEN",
    value: "long enough",
    flows: null,
    tools: [],
  });
  expect(
    screen.getByRole("button", { name: /^Save and start/u }),
  ).toBeInTheDocument();
});

it("says that a secret kept for other flows opens to every flow once saved", async () => {
  await open({
    ...NEEDS_TOKEN,
    secrets: [{ name: "PLAYGROUND_TOKEN", found: "limited", ready: false }],
  });

  expect(screen.getByRole("dialog")).toHaveTextContent(
    MESSAGES["SECRET.OPENED"].text,
  );
  expect(screen.getByLabelText("PLAYGROUND_TOKEN")).toHaveFocus();
});

it("refuses a short secret on its field and starts nothing", async () => {
  const { onTrust } = await open(NEEDS_TOKEN);
  const field = screen.getByLabelText("PLAYGROUND_TOKEN");
  fireEvent.change(field, { target: { value: "short" } });

  fireEvent.click(screen.getByRole("button", { name: /^Save and start/u }));

  await vi.waitFor(() => {
    expect(field).toHaveAccessibleDescription(
      "A secret holds at least 8 characters, so it can be masked.",
    );
  });
  expect(field).toHaveFocus();
  expect(host.set).not.toHaveBeenCalled();
  expect(onTrust).not.toHaveBeenCalled();
});

it("says that a secret was not saved and starts nothing", async () => {
  host.set.mockRejectedValue(new Error("lost"));
  const { onTrust } = await open(NEEDS_TOKEN);
  const field = screen.getByLabelText("PLAYGROUND_TOKEN");
  fireEvent.change(field, { target: { value: "long enough" } });

  fireEvent.click(screen.getByRole("button", { name: /^Save and start/u }));

  await vi.waitFor(() => {
    expect(field).toBeInvalid();
  });
  expect(onTrust).not.toHaveBeenCalled();
});

it("asks for the secret and shows the scripts in one window", async () => {
  await open({ ...NEEDS_TOKEN, questions: [question()] });

  expect(screen.getByLabelText("PLAYGROUND_TOKEN")).toBeVisible();
  expect(screen.getByRole("dialog")).toHaveTextContent("scripts/check.sh");
  expect(
    screen.getByRole("button", { name: /^Save, trust and start/u }),
  ).toBeVisible();
});

it("asks about the one script of a step test in its own words", async () => {
  await open(
    { ...NEEDS_TOKEN, secrets: [], questions: [question()] },
    { about: "test" },
  );

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Run this script?");
  expect(dialog).toHaveTextContent(
    "It runs on this device, with your rights, for this test and for the runs of this flow.",
  );
  expect(screen.getByRole("button", { name: /^Trust and run/u })).toBeVisible();
});

it("asks only about the scripts when every secret of the flow is found", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [{ name: "SLACK_BOT_TOKEN", found: "device", ready: true }],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Run the script of this flow?");
  expect(dialog).not.toHaveTextContent("SLACK_BOT_TOKEN");
  expect(
    screen.getByRole("button", { name: /Trust and start/u }),
  ).toBeInTheDocument();
});

it("lists the MCP servers to sign in to before the flow starts, and signs in to the one asked", async () => {
  const { onSignIn } = await open({
    flow: "triage",
    refused: null,
    missing: [],
    missingAgents: [],
    flowTrusts: [],
    secrets: [],
    tools: null,
    signIns: [
      { server: "linear", url: "https://mcp.linear.app/mcp", signedIn: false },
      { server: "notion", url: "https://mcp.notion.com/mcp", signedIn: true },
    ],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("/triage needs you to sign in to a server");
  expect(dialog).toHaveTextContent(MESSAGES["FLOW_START.SIGN_IN"].detail);
  expect(dialog).toHaveTextContent("mcp.linear.app");
  expect(dialog).toHaveTextContent("not signed in");
  expect(
    screen.queryByRole("button", { name: "Sign in to notion" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Trust and start" }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Sign in to linear" }));

  expect(onSignIn).toHaveBeenCalledWith("linear");
});

it("waits on the sign-in it opened and offers no other meanwhile", async () => {
  await open(
    {
      flow: "triage",
      refused: null,
      missing: [],
      missingAgents: [],
      flowTrusts: [],
      secrets: [],
      tools: null,
      signIns: [
        {
          server: "linear",
          url: "https://mcp.linear.app/mcp",
          signedIn: false,
        },
        {
          server: "jira",
          url: "https://mcp.atlassian.com/v1",
          signedIn: false,
        },
      ],
      questions: [],
    },
    { signingIn: "linear" },
  );

  expect(
    screen.getByRole("button", { name: "Sign in to linear" }),
  ).toHaveTextContent("Waiting…");
  expect(
    screen.getByRole("button", { name: "Sign in to jira" }),
  ).toBeDisabled();
});

const ONLY_TOOLS: CheckOf = {
  flow: "report",
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  questions: [],
  tools: startTools([
    startTool({ name: "stats", script: "stats/run.py" }),
    startTool({
      name: "lint",
      reason: "changed",
      changedBy: "Ada",
      changedAt: "2026-09-14T10:00:00.000Z",
    }),
  ]),
};

const TOOL_STATS = startTools([startTool({ name: "stats" })]);

function settle(): void {
  clock += 1000;
}

it("asks about every new or changed tool of the branch in one window", async () => {
  const { onTrust, onStartWithoutTools } = await open(ONLY_TOOLS);
  settle();

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("Trust 2 tools of this branch?");
  expect(dialog).toHaveAccessibleDescription(
    "They are new or changed on feat/stats since you last trusted them.",
  );
  expect(dialog).toHaveTextContent("stats/run.py");
  expect(dialog).toHaveTextContent(/lint\.sh\s*Changed\s*Ada, /u);
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Start without them" }));
  expect(onStartWithoutTools).toHaveBeenCalledOnce();
  expect(onTrust).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));
  expect(onTrust).toHaveBeenCalledOnce();
});

it("asks about a single tool in the singular", async () => {
  await open({ ...ONLY_TOOLS, tools: TOOL_STATS });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("Trust 1 tool of this branch?");
  expect(dialog).toHaveAccessibleDescription(
    "It is new or changed on feat/stats since you last trusted it.",
  );
  expect(
    screen.getByRole("button", { name: "Start without it" }),
  ).toBeVisible();
});

it("shows the script of a tool without the title the trust covers, and says which tool loads files outside", async () => {
  await open({
    ...ONLY_TOOLS,
    tools: startTools([
      startTool({ name: "stats" }),
      startTool({ name: "lint", loadsOutside: true }),
    ]),
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("echo stats");
  expect(dialog).not.toHaveTextContent("--- stats.sh");
  expect(dialog).toHaveTextContent(
    /echo lint\s*It loads files outside \.verdikt\/tools, which this does not cover\./u,
  );
  expect(screen.getAllByText(/^It loads files outside/u)).toHaveLength(1);
});

it("names the helper that changed above the card of its tool only", async () => {
  const diff = {
    added: 1,
    removed: 0,
    lines: [
      { change: "added" as const, before: null, after: 1, text: "KEY = 2" },
    ],
  };
  await open({
    ...ONLY_TOOLS,
    tools: startTools([
      startTool({
        name: "stats",
        reason: "changed",
        diff: { ...diff, files: ["stats.sh"] },
      }),
      startTool({
        name: "lint",
        reason: "changed",
        diff: { ...diff, files: ["_api.sh"] },
      }),
    ]),
  });

  expect(screen.getByRole("dialog")).toHaveTextContent(
    /In _api\.sh\s*lint\.sh/u,
  );
  expect(screen.getAllByText(/^In /u)).toHaveLength(1);
});

it("does not take the second press of the click that opened it for an answer about the tools", async () => {
  const { onTrust } = await open(ONLY_TOOLS);

  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(onTrust).not.toHaveBeenCalled();
});

it("does not offer to start without a tool the flow needs", async () => {
  await open({
    ...ONLY_TOOLS,
    tools: { ...TOOL_STATS, canLeaveOut: false },
  });

  expect(
    screen.queryByRole("button", { name: /without/u }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /^Trust and start/u }),
  ).toBeVisible();
});

it("asks about the scripts and the tools in one window, and says that leaving the tools out still trusts the script", async () => {
  const { onStartWithoutTools } = await open({
    ...ONLY_TOOLS,
    questions: [question()],
  });
  settle();

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("Run 1 script and trust 2 tools?");
  expect(dialog).toHaveTextContent(/scripts\/check\.sh.*stats\/run\.py/su);
  fireEvent.click(
    screen.getByRole("button", { name: "Trust only the script" }),
  );
  expect(onStartWithoutTools).toHaveBeenCalledOnce();
});

it("saves the secret of the flow before it starts without the tools", async () => {
  const { onStartWithoutTools } = await open({
    ...NEEDS_TOKEN,
    tools: TOOL_STATS,
  });
  settle();
  expect(
    screen.getByRole("button", { name: /^Save, trust and start/u }),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText("PLAYGROUND_TOKEN"), {
    target: { value: "long enough" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save and start without it" }),
  );

  await vi.waitFor(() => {
    expect(onStartWithoutTools).toHaveBeenCalledOnce();
  });
  expect(host.set).toHaveBeenCalledOnce();
});

it("says that a file changed since the question the person answered", async () => {
  await open(ONLY_TOOLS, { changedMeanwhile: true });

  expect(screen.getByRole("alert")).toHaveTextContent(
    MESSAGES["FLOW_START.CHANGED_MEANWHILE"].text,
  );
});

const TRUSTING: CheckOf = {
  ...ONLY_TOOLS,
  flow: "fetch-videos",
  tools: startTools([
    startTool({
      name: "videos/fetch",
      reason: "changed",
      changedBy: "Sam",
      changedAt: "2026-09-14T10:00:00.000Z",
    }),
  ]),
  flowTrusts: [flowTrust({ flow: "fetch-videos", tools: ["videos/fetch"] })],
};

const NOTE =
  "Its new and changed tools then run without asking you. The next start asks again if this file or one of its tools changed.";

it("asks to let a flow trust its tools, with the line of its file, then its tools", async () => {
  const { onTrust, onAskForTools } = await open(TRUSTING);
  settle();

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("Let /fetch-videos trust its tools?");
  expect(dialog).toHaveAccessibleDescription(
    "Sam changed this file on sam/fetch-videos. Its trust-tools line is not on main yet.",
  );
  expect(dialog).toHaveTextContent(
    /\.verdikt\/flows\/fetch-videos\.yaml.*trust-tools: true.*videos\/fetch\.sh\s*Changed.*Its new and changed tools/su,
  );
  expect(screen.getByText(NOTE)).toBeVisible();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Ask me for its tools" }));
  expect(onAskForTools).toHaveBeenCalledOnce();
  expect(onTrust).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));
  expect(onTrust).toHaveBeenCalledOnce();
});

it("does not take the second press of the click that opened it for a trust of the flow, even with no new tool", async () => {
  const { onTrust } = await open({ ...TRUSTING, tools: null });
  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));
  expect(onTrust).not.toHaveBeenCalled();
});

it("shows the whole file of a personal flow, which has no version to compare with", async () => {
  await open({
    ...TRUSTING,
    flowTrusts: [
      flowTrust({
        flow: "fetch-videos",
        reason: "personal",
        branch: null,
        base: null,
        diff: null,
      }),
    ],
  });
  expect(screen.getByRole("dialog")).toHaveTextContent(
    /version: 2.*trust-tools: true.*- tool: videos\/fetch/su,
  );
});

it("asks about a flow and the flow it runs in one window, and says why for each", async () => {
  await open({
    ...TRUSTING,
    questions: [question()],
    flowTrusts: [
      ...(TRUSTING.flowTrusts ?? []),
      flowTrust({ flow: "publish", reason: "local", branch: null }),
    ],
  });
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName(
    "Run 1 script and let 2 flows trust their tools?",
  );
  expect(dialog).toHaveAccessibleDescription(
    "Each flow has a trust-tools line. Each script runs as you, with the network.",
  );
  expect(dialog).toHaveTextContent(
    "Sam changed this file on sam/fetch-videos.",
  );
  expect(dialog).toHaveTextContent("This line is in your local changes.");
  expect(
    screen.getByRole("button", { name: "Ask me for their tools" }),
  ).toBeVisible();
});
