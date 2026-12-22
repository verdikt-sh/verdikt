import type { StartCheck, StartQuestion } from "@repo/sdk";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { MESSAGES } from "~/lib/messages";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const CHECK_SCRIPT = "#!/bin/sh\njq --version\n";

function question(over: Partial<StartQuestion> = {}): StartQuestion {
  return {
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
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});

afterEach(() => {
  vi.restoreAllMocks();
});

type CheckOf = Omit<StartCheck, "signIns"> &
  Partial<Pick<StartCheck, "signIns">>;

async function open(given: CheckOf, signingIn: string | null = null) {
  const check: StartCheck = { signIns: [], ...given };
  const onTrust = vi.fn();
  const onCancel = vi.fn();
  const onAddSecret = vi.fn();
  const onSignIn = vi.fn();
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <FlowScriptsTrustDialog
          check={check}
          onTrust={onTrust}
          onCancel={onCancel}
          onAddSecret={onAddSecret}
          onSignIn={onSignIn}
          signingIn={signingIn}
        />
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("dialog");
  return { onTrust, onCancel, onAddSecret, onSignIn };
}

it("lists every script of the flow it has not run yet, with its place and its whole text", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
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
  expect(dialog).toHaveTextContent("organisation, new");
  expect(
    await screen.findAllByText("jq --version", { exact: false }),
  ).toHaveLength(2);
});

it("shows what changed in a new version of an organisation script", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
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
  expect(dialog).toHaveTextContent("organisation, changed");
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
    secrets: [],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent(
    "This flow requires commands Verdikt cannot find",
  );
  expect(dialog).toHaveTextContent(
    "Install what is missing where Claude finds it, then start the flow again.",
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

it("says why a flow cannot start with what was typed, and offers no way to start", async () => {
  const { onTrust } = await open({
    flow: "ship-compare",
    refused: "/ship needs its issue: type it after /ship.",
    missing: ["jq"],
    secrets: [],
    questions: [question()],
  });

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent(
    "This flow cannot start with what you typed",
  );
  expect(dialog).toHaveTextContent(
    "/ship needs its issue: type it after /ship.",
  );
  expect(dialog).not.toHaveTextContent("jq");
  expect(
    screen.queryByRole("button", { name: /Trust and start/u }),
  ).not.toBeInTheDocument();
  expect(onTrust).not.toHaveBeenCalled();
});

it("names the secrets a flow needs, where each was found, and offers no way to start while one is missing", async () => {
  const { onTrust, onAddSecret } = await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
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
  expect(dialog).toHaveTextContent("/ship-compare needs 5 secrets");
  expect(dialog).toHaveTextContent(MESSAGES["FLOW_START.SECRETS"].detail);
  const rows = screen.getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "GITHUB_TOKENshell",
    "SLACK_BOT_TOKENthis Mac",
    "NPM_TOKENmissingAdd",
    "SENTRY_TOKENother flows onlyAdd",
    "SONAR_TOKENunreadableAdd",
  ]);
  expect(dialog).toHaveTextContent(
    "Looked up on this Mac, then in your shell.",
  );
  expect(dialog).not.toHaveTextContent("jq --version");
  expect(
    screen.queryByRole("button", { name: /Trust and start/u }),
  ).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  expect(onTrust).not.toHaveBeenCalled();

  const add = screen.getByRole("link", { name: "Add NPM_TOKEN" });
  expect(add).toHaveAttribute("href", "/settings/secrets");
  fireEvent.click(add);
  expect(onAddSecret).toHaveBeenCalledTimes(1);
});

it("asks only about the scripts when every secret of the flow is found", async () => {
  await open({
    flow: "ship-compare",
    refused: null,
    missing: [],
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
    secrets: [],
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
      secrets: [],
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
    "linear",
  );

  expect(
    screen.getByRole("button", { name: "Sign in to linear" }),
  ).toHaveTextContent("Waiting…");
  expect(
    screen.getByRole("button", { name: "Sign in to jira" }),
  ).toBeDisabled();
});
