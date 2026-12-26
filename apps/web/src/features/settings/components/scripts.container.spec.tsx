import { ORPCError } from "@orpc/client";
import type { TrustedRepos } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ScriptsContainer } from "~/features/settings/scripts.container";
import { scriptRunQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  trusted: vi.fn<() => Promise<unknown>>(),
  revoke: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    script: {
      get: () => new Promise(() => undefined),
      trusted: () => host.trusted(),
      revoke: (input: unknown) => host.revoke(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const PLATFORM = "0190a4c0-0000-7000-8000-0000000000a1";
const WIDGET = "0190a4c0-0000-7000-8000-0000000000a2";

const LAUNCH = { script: "launch", file: ".verdikt/launch.sh" } as const;
const TEARDOWN = { script: "teardown", file: ".verdikt/teardown.sh" } as const;

const TRUSTED: TrustedRepos = {
  repos: [
    {
      repoId: PLATFORM,
      name: "platform",
      scripts: [LAUNCH, TEARDOWN],
      flowScripts: [],
      mcpServers: [],
    },
    {
      repoId: WIDGET,
      name: "widget",
      scripts: [LAUNCH],
      flowScripts: [],
      mcpServers: [],
    },
  ],
  personalMcpServers: [],
  portRangeSize: 20,
};

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.trusted.mockResolvedValue(TRUSTED);
});

function openScripts(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ScriptsContainer />
    </QueryClientProvider>,
  );
  return queryClient;
}

function rowOf(name: string): HTMLElement {
  const row = screen
    .getAllByRole("listitem")
    .find((item) => within(item).queryByText(name) !== null);
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

it("explains both scripts and the ports, the way the mockup does", async () => {
  openScripts();

  expect(
    await screen.findByRole("heading", { level: 1, name: "Scripts" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Each task gets its own worktree. Two scripts in the repo prepare it and clean it up.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
  expect(screen.getByText(".verdikt/teardown.sh")).toBeInTheDocument();
  expect(
    await screen.findByText(/the first of 20 ports of its own/u),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/PORT=\$VERDIKT_PORT docker compose up -d/u),
  ).toBeInTheDocument();
});

it("lists each trusted repo with the scripts it trusts, and a Revoke", async () => {
  openScripts();

  await screen.findByText("platform");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(rowOf("platform")).toHaveTextContent(
    "Trusted · launch.sh, teardown.sh",
  );
  expect(rowOf("widget")).toHaveTextContent("Trusted · launch.sh");
  expect(
    within(rowOf("widget")).getByRole("button", { name: "Revoke widget" }),
  ).toBeInTheDocument();
});

it("counts the flow scripts and MCP servers a repo is trusted for, and gives each one its own line", async () => {
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    repos: [
      {
        ...TRUSTED.repos[1],
        flowScripts: [".verdikt/scripts/context.sh", "scripts/check.sh"],
        mcpServers: [".verdikt/mcp.yaml#issues"],
      },
      {
        ...TRUSTED.repos[0],
        scripts: [],
        flowScripts: ["scripts/check.sh"],
      },
    ],
  });
  openScripts();
  await screen.findByText("widget");

  const widget = within(rowOf("widget"));
  expect(
    widget.getByText("Trusted · launch.sh, 2 flow scripts, 1 MCP server"),
  ).toBeInTheDocument();
  for (const line of [
    ".verdikt/scripts/context.sh",
    "scripts/check.sh",
    ".verdikt/mcp.yaml#issues",
  ]) {
    expect(widget.getByText(line)).toBeInTheDocument();
  }
  expect(
    within(rowOf("platform")).getByText("Trusted · 1 flow script"),
  ).toBeInTheDocument();
});

it("lists the MCP servers only the user declares under the repos, and puts them back when the host refuses to revoke them", async () => {
  const answer = Promise.withResolvers<null>();
  host.revoke.mockReturnValue(answer.promise);
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    personalMcpServers: ["~/.verdikt/mcp.yaml#notes"],
  });
  openScripts();
  await screen.findByText("~/.verdikt/mcp.yaml#notes");
  expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
    /^PersonalTrusted · 1 MCP server~\/\.verdikt\/mcp\.yaml#notesRevoke$/u,
  );

  fireEvent.click(screen.getByRole("button", { name: "Revoke Personal" }));

  await vi.waitFor(() => {
    expect(screen.queryByText("Personal")).not.toBeInTheDocument();
  });
  expect(host.revoke).toHaveBeenCalledWith({ repoId: null });
  expect(rowOf("widget")).toHaveFocus();
  host.trusted.mockReturnValue(new Promise(() => undefined));
  answer.reject(new ORPCError("INTERNAL_SERVER_ERROR"));
  expect(await screen.findByText("Personal")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

it("shows that the trusted repositories are loading, while it explains the scripts", () => {
  host.trusted.mockReturnValue(new Promise(() => undefined));
  openScripts();

  expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
});

it("revokes a repo at once, reads the list and the questions of its scripts again, and moves the focus to the next row", async () => {
  host.revoke.mockResolvedValue(null);
  const queryClient = openScripts();
  const asked = scriptRunQuery(
    "0190a4c0-0000-7000-8000-000000000001",
    "launch",
  ).queryKey;
  queryClient.setQueryData(asked, null as never);
  await screen.findByText("platform");
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    repos: [TRUSTED.repos[1]],
  });

  const revoke = screen.getByRole("button", { name: "Revoke platform" });
  revoke.focus();
  fireEvent.click(revoke);

  await vi.waitFor(() => {
    expect(screen.queryByText("platform")).not.toBeInTheDocument();
  });
  expect(host.revoke).toHaveBeenCalledWith({ repoId: PLATFORM });
  expect(queryClient.getQueryState(asked)?.isInvalidated).toBe(true);
  expect(rowOf("widget")).toHaveFocus();
});

it("takes a revoked repo out before the host answers, and puts it back in its place when the host refuses", async () => {
  const answer = Promise.withResolvers<null>();
  host.revoke.mockReturnValue(answer.promise);
  openScripts();
  await screen.findByText("platform");

  fireEvent.click(screen.getByRole("button", { name: "Revoke platform" }));
  await vi.waitFor(() => {
    expect(screen.queryByText("platform")).not.toBeInTheDocument();
  });
  expect(rowOf("widget")).toBeInTheDocument();
  host.trusted.mockReturnValue(new Promise(() => undefined));
  answer.reject(new ORPCError("REPO.GONE"));

  expect(await screen.findByText("platform")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("platform");
});

it("keeps the focus in the section once the last trusted repo is revoked", async () => {
  host.revoke.mockResolvedValue(null);
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    repos: [TRUSTED.repos[1]],
  });
  openScripts();
  await screen.findByText("widget");
  host.trusted.mockResolvedValue({ ...TRUSTED, repos: [] });

  fireEvent.click(screen.getByRole("button", { name: "Revoke widget" }));

  expect(
    await screen.findByText("No repository trusted yet."),
  ).toBeInTheDocument();
  expect(document.body).not.toHaveFocus();
});

it("tells why the host refused to revoke", async () => {
  host.revoke.mockRejectedValue(new ORPCError("REPO.GONE"));
  openScripts();
  await screen.findByText("platform");

  fireEvent.click(screen.getByRole("button", { name: "Revoke widget" }));

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("REPO.GONE");
  });
});

it("says the trusted repositories could not be read, and still explains the scripts", async () => {
  host.trusted.mockRejectedValue(new Error("down"));
  openScripts();

  expect(
    await screen.findByText("The repositories you trust could not be read."),
  ).toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
});

it("says when no repository is trusted yet", async () => {
  host.trusted.mockResolvedValue({
    repos: [],
    personalMcpServers: [],
    portRangeSize: 10,
  });
  openScripts();

  expect(
    await screen.findByText("No repository trusted yet."),
  ).toBeInTheDocument();
});
