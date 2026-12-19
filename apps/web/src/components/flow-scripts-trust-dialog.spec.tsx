import type { StartCheck, StartQuestion } from "@repo/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";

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

async function open(check: StartCheck) {
  const onTrust = vi.fn();
  const onCancel = vi.fn();
  render(
    <FlowScriptsTrustDialog
      check={check}
      onTrust={onTrust}
      onCancel={onCancel}
    />,
  );
  await screen.findByRole("dialog");
  return { onTrust, onCancel };
}

it("lists every script of the flow it has not run yet, with its place and its whole text", async () => {
  await open({
    refused: null,
    missing: [],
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
    refused: null,
    missing: [],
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
    refused: null,
    missing: [],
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
    refused: null,
    missing: [],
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
    refused: null,
    missing: ["jq", "yq"],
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
    refused: "/ship needs its issue: type it after /ship.",
    missing: ["jq"],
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
