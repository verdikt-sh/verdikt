import { ORPCError } from "@orpc/client";
import type { TrustedRepos } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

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

const scrolledIntoView = vi.fn<Element["scrollIntoView"]>();

const PLATFORM = "0190a4c0-0000-7000-8000-0000000000a1";
const WIDGET = "0190a4c0-0000-7000-8000-0000000000a2";

const NONE_YET =
  "None yet. Verdikt asks before it first runs a repository's scripts or tools.";

const NOT_READ = "The repositories you trust could not be read.";

const LAUNCH = { script: "launch", file: ".verdikt/launch.sh" } as const;
const TEARDOWN = { script: "teardown", file: ".verdikt/teardown.sh" } as const;

const TRUSTED: TrustedRepos = {
  repos: [
    {
      repoId: PLATFORM,
      name: "platform",
      scripts: [LAUNCH, TEARDOWN],
      flows: [],
      flowScripts: [],
      tools: [],
      mcpServers: [],
    },
    {
      repoId: WIDGET,
      name: "widget",
      scripts: [LAUNCH],
      flows: [],
      flowScripts: [],
      tools: [],
      mcpServers: [],
    },
  ],
  personalFlows: [],
  personalTools: [],
  personalMcpServers: [],
  portRangeSize: 20,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  scrolledIntoView.mockReset();
  Element.prototype.scrollIntoView = scrolledIntoView;
  for (const call of Object.values(host)) call.mockReset();
  host.trusted.mockResolvedValue(TRUSTED);
});

function openScripts(address?: string): QueryClient {
  return visitScripts(address).queryClient;
}

function visitScripts(address = "/settings/scripts"): {
  queryClient: QueryClient;
  leave: () => void;
} {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: ScriptsContainer }),
    history: createMemoryHistory({ initialEntries: [address] }),
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, leave: unmount };
}

function rowOf(name: string): HTMLElement {
  const row = screen
    .getAllByRole("listitem")
    .find((item) => within(item).queryByText(name) !== null);
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

it("shows both scripts, when each one runs and the ports, even when a repo is trusted already", async () => {
  openScripts();
  await screen.findByText("platform");
  expect(
    screen.getByRole("heading", { level: 1, name: "Scripts" }),
  ).toBeInTheDocument();
  const section = within(
    screen.getByRole("region", { name: "Add scripts to a repository" }),
  );

  expect(section.getByText(".verdikt/launch.sh")).toBeInTheDocument();
  expect(section.getByText(/^Runs once, before the agent/u)).toBeVisible();
  expect(section.getByText(".verdikt/teardown.sh")).toBeInTheDocument();
  expect(section.getByText(/^Runs when the task is turned off/u)).toBeVisible();
  expect(section.getByText(/^Each task keeps 20 ports/u)).toBeInTheDocument();
  expect(
    section.getByText(/PORT=\$VERDIKT_PORT docker compose up -d/u),
  ).toBeInTheDocument();
  expect(section.getByText(/docker compose down/u)).toBeInTheDocument();
});

it.each([
  { file: ".verdikt/launch.sh", line: "pnpm install --frozen-lockfile" },
  { file: ".verdikt/teardown.sh", line: "docker compose down" },
])(
  "copies the example of $file, and says so on its button",
  async ({ file, line }) => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    openScripts();
    await screen.findByText("platform");

    fireEvent.click(
      screen.getByRole("button", { name: `Copy example of ${file}` }),
    );

    expect(
      await screen.findByRole("button", { name: "Copied" }),
    ).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(line));
    expect(host.notify).not.toHaveBeenCalled();
  },
);

it("tells when an example could not be copied", async () => {
  vi.stubGlobal("navigator", {
    clipboard: { writeText: () => Promise.reject(new Error("refused")) },
  });
  openScripts();
  await screen.findByText("platform");

  fireEvent.click(
    screen.getByRole("button", { name: "Copy example of .verdikt/launch.sh" }),
  );

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SCRIPT.EXAMPLE_NOT_COPIED");
  });
  expect(
    screen.getByRole("button", { name: "Copy example of .verdikt/launch.sh" }),
  ).toBeInTheDocument();
});

it("lists each trusted repo with the scripts it trusts, and a Revoke", async () => {
  openScripts();

  await screen.findByText("platform");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(rowOf("platform")).toHaveTextContent(
    /^platformlaunch\.sh, teardown\.shRevoke$/u,
  );
  expect(rowOf("widget")).toHaveTextContent(/^widgetlaunch\.shRevoke$/u);
  expect(
    within(rowOf("widget")).getByRole("button", { name: "Revoke widget" }),
  ).toBeInTheDocument();
});

it("counts the flow scripts, tools and MCP servers a repo is trusted for, and gives each one its own line", async () => {
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    repos: [
      {
        ...TRUSTED.repos[1],
        flows: [],
        flowScripts: [".verdikt/scripts/context.sh", "scripts/check.sh"],
        tools: ["clients/add"],
        mcpServers: [".verdikt/mcp.yaml#issues"],
      },
      {
        ...TRUSTED.repos[0],
        scripts: [],
        flows: [],
        flowScripts: ["scripts/check.sh"],
      },
    ],
  });
  openScripts();
  await screen.findByText("widget");

  const widget = within(rowOf("widget"));
  expect(rowOf("widget")).toHaveTextContent(
    /^widgetlaunch\.sh, 2 flow scripts, 1 tool, 1 MCP server\.verdikt/u,
  );
  for (const line of [
    ".verdikt/scripts/context.sh",
    "scripts/check.sh",
    ".verdikt/mcp.yaml#issues",
  ]) {
    expect(widget.getByText(line)).toBeInTheDocument();
  }
  expect(widget.getByRole("group", { name: "Tools" })).toHaveTextContent(
    /^clients\/add$/u,
  );
  expect(
    within(rowOf("platform")).getByText("1 flow script"),
  ).toBeInTheDocument();
});

it("lists the flows trusted with their tools, those of a repo and the user's own", async () => {
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    repos: [
      {
        ...TRUSTED.repos[1],
        flows: ["fetch-videos", "publish"],
        tools: ["clients/add"],
      },
    ],
    personalFlows: ["tidy-notes"],
  });
  openScripts();
  await screen.findByText("widget");

  expect(rowOf("widget")).toHaveTextContent(
    /^widgetlaunch\.sh, 2 flows with their tools, 1 tool\/fetch-videos/u,
  );
  expect(
    within(rowOf("widget")).getByRole("group", {
      name: "Flows with their tools",
    }),
  ).toHaveTextContent(/^\/fetch-videos\/publish$/u);
  expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
    /^Personal1 flow with its tools\/tidy-notesRevoke$/u,
  );
});

it("lists the MCP servers only the user declares under the repos, and puts them back when the host refuses to revoke them", async () => {
  const answer = Promise.withResolvers<null>();
  host.revoke.mockReturnValue(answer.promise);
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    personalFlows: [],
    personalTools: [],
    personalMcpServers: ["~/.verdikt/mcp.yaml#notes"],
  });
  openScripts();
  await screen.findByText("~/.verdikt/mcp.yaml#notes");
  expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
    /^Personal1 MCP server~\/\.verdikt\/mcp\.yaml#notesRevoke$/u,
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

it("shows that the trusted repositories are loading", async () => {
  host.trusted.mockReturnValue(new Promise(() => undefined));
  openScripts();

  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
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

  expect(await screen.findByText(NONE_YET)).toBeInTheDocument();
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

it("still tells why the host refused to revoke once the page is left", async () => {
  const answer = Promise.withResolvers<null>();
  host.revoke.mockReturnValue(answer.promise);
  const { leave } = visitScripts();
  await screen.findByText("platform");
  fireEvent.click(screen.getByRole("button", { name: "Revoke widget" }));
  await vi.waitFor(() => {
    expect(host.revoke).toHaveBeenCalled();
  });

  leave();
  answer.reject(new ORPCError("REPO.GONE"));

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("REPO.GONE");
  });
});

it("keeps the failure, the help and the focus in place while it reads again, then moves the focus to the list", async () => {
  host.trusted.mockRejectedValueOnce(new Error("down"));
  openScripts();
  const again = await screen.findByRole("button", { name: "Try again" });
  const answer = Promise.withResolvers<TrustedRepos>();
  host.trusted.mockReturnValue(answer.promise);

  again.focus();
  fireEvent.click(again);

  await vi.waitFor(() => {
    expect(again).toHaveAttribute("aria-disabled", "true");
  });
  expect(again).toHaveFocus();
  expect(screen.getByText(NOT_READ)).toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
  fireEvent.click(again);
  expect(host.trusted).toHaveBeenCalledTimes(2);

  answer.resolve(TRUSTED);

  expect(await screen.findByText("platform")).toBeInTheDocument();
  expect(screen.queryByText(NOT_READ)).not.toBeInTheDocument();
  await vi.waitFor(() => {
    expect(
      screen.getByRole("heading", { name: "Repositories you trust" }),
    ).toHaveFocus();
  });
});

it("leaves the focus where the user moved it while it read again", async () => {
  host.trusted.mockRejectedValueOnce(new Error("down"));
  openScripts();
  const again = await screen.findByRole("button", { name: "Try again" });
  const answer = Promise.withResolvers<TrustedRepos>();
  host.trusted.mockReturnValue(answer.promise);
  again.focus();
  fireEvent.click(again);
  const copy = screen.getByRole("button", {
    name: "Copy example of .verdikt/launch.sh",
  });
  copy.focus();

  answer.resolve(TRUSTED);

  await screen.findByText("platform");
  await answer.promise;
  expect(copy).toHaveFocus();
});

it("says a later read failed above the list it read before", async () => {
  const queryClient = openScripts();
  await screen.findByText("platform");
  host.trusted.mockRejectedValue(new Error("down"));

  await queryClient.invalidateQueries();

  expect(await screen.findByText(NOT_READ)).toBeInTheDocument();
  expect(screen.getByText("platform")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

it("brings the examples into view for who asks how scripts work", async () => {
  openScripts("/settings/scripts#how-scripts-work");
  await screen.findByText("platform");

  expect(scrolledIntoView).toHaveBeenCalled();
});

it.each([
  { order: "as asked", first: PLATFORM, second: WIDGET },
  { order: "the other way round", first: WIDGET, second: PLATFORM },
])(
  "puts back both repos in their place when the host refuses two revokes at once, $order",
  async ({ first, second }) => {
    const answers = new Map([
      [PLATFORM, Promise.withResolvers<null>()],
      [WIDGET, Promise.withResolvers<null>()],
    ]);
    host.revoke.mockImplementation((input) =>
      input === null || typeof input !== "object"
        ? Promise.resolve(null)
        : (answers.get(String(Reflect.get(input, "repoId")))?.promise ??
          Promise.resolve(null)),
    );
    openScripts();
    await screen.findByText("platform");
    fireEvent.click(screen.getByRole("button", { name: "Revoke platform" }));
    await vi.waitFor(() => {
      expect(screen.queryByText("platform")).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Revoke widget" }));
    await screen.findByText(NONE_YET);
    host.trusted.mockReturnValue(new Promise(() => undefined));

    answers.get(first)?.reject(new ORPCError("REPO.GONE"));
    await vi.waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
    });
    answers.get(second)?.reject(new ORPCError("REPO.GONE"));

    await vi.waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
    });
    const [top, bottom] = screen.getAllByRole("listitem");
    expect(top).toHaveTextContent("platform");
    expect(bottom).toHaveTextContent("widget");
  },
);

it("says the trusted repositories could not be read, and still explains the scripts", async () => {
  host.trusted.mockRejectedValue(new Error("down"));
  openScripts();

  expect(await screen.findByText(NOT_READ)).toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
});

it("lists the user's own MCP servers when they trust no repository, and explains the scripts", async () => {
  host.trusted.mockResolvedValue({
    ...TRUSTED,
    repos: [],
    personalFlows: [],
    personalTools: [],
    personalMcpServers: ["~/.verdikt/mcp.yaml#notes"],
  });
  openScripts();

  expect(await screen.findByText("Personal")).toBeInTheDocument();
  expect(screen.queryByText(NONE_YET)).not.toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
});

it("says when no repository is trusted yet, and explains the scripts at once", async () => {
  host.trusted.mockResolvedValue({
    repos: [],
    personalFlows: [],
    personalTools: [],
    personalMcpServers: [],
    portRangeSize: 10,
  });
  openScripts();

  expect(await screen.findByText(NONE_YET)).toBeInTheDocument();
  expect(screen.getByText(".verdikt/launch.sh")).toBeInTheDocument();
});
