import type {
  ToolDetailRead,
  ToolTrusted,
  TriggerTool,
  TrustToolInput,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { toolDetail, toolSummary } from "~/__tests__/tools";
import { TriggerToolTrust } from "~/features/automations/components/trigger-tool-trust";
import type { TriggerToolRef } from "~/features/automations/lib/trigger-draft";

const host = vi.hoisted(() => ({
  tool: vi.fn<
    (input: { repoId: string | null; name: string }) => Promise<ToolDetailRead>
  >(),
  trust: vi.fn<(input: TrustToolInput) => Promise<ToolTrusted>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: { get: (input) => host.tool(input) },
    automation: { trustTool: (input) => host.trust(input) },
  });
});

const TOOL = {
  level: "personal",
  repoId: null,
  name: "tickets/ready",
} as const;

const FOUND: TriggerTool = {
  ...TOOL,
  description: null,
  inputs: [],
  fields: [],
  saysWhoActed: true,
  secrets: [],
  trust: "trusted",
  fingerprint: "one",
  problem: null,
};

function read({
  fingerprint,
  line,
  trust = "new",
}: {
  fingerprint: string;
  line: string;
  trust?: "new" | "changed";
}): NonNullable<ToolDetailRead> {
  return toolDetail(
    toolSummary({
      name: TOOL.name,
      level: "personal",
      trust,
      secrets: ["TICKETS_KEY"],
    }),
    {
      approval: {
        fingerprint,
        content: `--- tickets/ready.sh\n${line}\n`,
        holdsMore: false,
        loadsOutside: false,
        diff: null,
      },
    },
  );
}

function show(tool: TriggerToolRef = TOOL) {
  const said = { open: vi.fn(), trusted: vi.fn() };
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TriggerToolTrust
        tool={tool}
        open
        onOpenChange={said.open}
        onTrusted={said.trusted}
      />
    </QueryClientProvider>,
  );
  return said;
}

function trustButton(): HTMLElement {
  return screen.getByRole("button", { name: /^Trust/u });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  for (const mock of Object.values(host)) mock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TriggerToolTrust", () => {
  it("shows the script and what it gets, and trusts the version shown", async () => {
    host.tool.mockResolvedValue(
      read({ fingerprint: "one", line: "echo first" }),
    );
    host.trust.mockResolvedValue({ outcome: "trusted", tool: FOUND });
    const said = show();

    expect(await screen.findByText("echo first")).toBeVisible();
    expect(
      screen.getByRole("dialog", {
        name: "Let Verdikt run this tool by itself?",
      }),
    ).toHaveAccessibleDescription(
      "It runs again and again as you, with TICKETS_KEY, while Verdikt is open.",
    );
    await userEvent.click(trustButton());

    await waitFor(() => {
      expect(said.trusted).toHaveBeenCalledOnce();
    });
    expect(said.open).toHaveBeenCalledWith(false);
    expect(host.tool).toHaveBeenCalledWith({
      repoId: null,
      name: "tickets/ready",
    });
    expect(host.trust).toHaveBeenCalledWith({ ...TOOL, fingerprint: "one" });
  });

  it("opens at once and trusts nothing before the script is there", async () => {
    host.tool.mockReturnValue(new Promise(() => undefined));
    show();

    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(trustButton()).toBeDisabled();
  });

  it("shows the script again when it changed under the eyes of its reader", async () => {
    host.tool.mockResolvedValueOnce(
      read({ fingerprint: "one", line: "echo first" }),
    );
    host.tool.mockResolvedValue(
      read({ fingerprint: "two", line: "echo second" }),
    );
    host.trust.mockResolvedValueOnce({ outcome: "changed", tool: null });
    host.trust.mockResolvedValue({ outcome: "trusted", tool: FOUND });
    const said = show();
    await screen.findByText("echo first");

    await userEvent.click(trustButton());

    expect(await screen.findByText("echo second")).toBeVisible();
    expect(
      screen.getByText(
        "Its file changed while you read it, so nothing was trusted. This is the new version.",
      ),
    ).toBeVisible();
    expect(said.trusted).not.toHaveBeenCalled();
    expect(said.open).not.toHaveBeenCalled();
    await userEvent.click(trustButton());

    await waitFor(() => {
      expect(said.trusted).toHaveBeenCalledOnce();
    });
    expect(host.trust).toHaveBeenLastCalledWith({
      ...TOOL,
      fingerprint: "two",
    });
  });

  it("says a script that changed since the last time is a change", async () => {
    host.tool.mockResolvedValue(
      read({ fingerprint: "two", line: "echo second", trust: "changed" }),
    );
    show();

    expect(
      await screen.findByRole("dialog", { name: "Trust this change?" }),
    ).toBeVisible();
  });

  it("says the tool is gone, with nothing to trust", async () => {
    host.tool.mockResolvedValue(null);
    show();

    expect(
      await screen.findByText("This tool is no longer there."),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Trust/u }),
    ).not.toBeInTheDocument();
  });

  it("never shows the user's own script for the one of a repository that is gone", async () => {
    host.tool.mockResolvedValue(
      read({ fingerprint: "one", line: "echo mine" }),
    );
    show({ ...TOOL, level: "project", repoId: "repo-1" });

    expect(
      await screen.findByText("This tool is no longer there."),
    ).toBeVisible();
    expect(screen.queryByText("echo mine")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Trust/u }),
    ).not.toBeInTheDocument();
  });

  it("says in the dialog that the tool could not be trusted", async () => {
    host.tool.mockResolvedValue(
      read({ fingerprint: "one", line: "echo first" }),
    );
    host.trust.mockRejectedValue(new Error("the host is gone"));
    const said = show();
    await screen.findByText("echo first");

    await userEvent.click(trustButton());

    expect(
      await screen.findByText("This tool could not be trusted. Try again."),
    ).toBeVisible();
    expect(said.open).not.toHaveBeenCalled();
  });
});
