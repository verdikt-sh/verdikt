import type {
  FlowGroups,
  LastToolCalls,
  OpenInList,
  RepoList,
  ToolDetail,
  ToolGroups,
  ToolUses,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  toolCall,
  toolDetail,
  toolGroups,
  toolInput,
  toolRepoId,
  toolSummary,
} from "~/__tests__/tools";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ToolDetailContainer } from "~/features/tools/tool-detail.container";
import { ToolsListContainer } from "~/features/tools/tools-list.container";
import { toolGroupsQuery } from "~/lib/tool-queries";
import { validateToolSearch } from "~/lib/tool-ref";

type ToolFile = { repoId: string | null; name: string; file: string };

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  lastCalls: vi.fn<() => Promise<LastToolCalls>>(),
  get: vi.fn<(input: unknown) => Promise<ToolDetail | null>>(),
  showFile: vi.fn<(input: unknown) => Promise<never>>(),
  remove: vi.fn<(input: ToolFile) => Promise<null>>(),
  uses: vi.fn<() => Promise<ToolUses>>(),
  flows: vi.fn<() => Promise<FlowGroups>>(),
  copy: vi.fn<(text: string) => Promise<void>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
    notifySaveRefused: host.notify,
  };
});

vi.mock("~/lib/clipboard", () => ({
  writeClipboard: async ({ text }: { text: string }) => {
    await host.copy(text);
    return true;
  },
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      lastCalls: () => host.lastCalls(),
      get: (input) => host.get(input),
      showFile: (input) => host.showFile(input),
      remove: (input) => host.remove(input),
      uses: () => host.uses(),
    },
    flow: { groups: () => host.flows() },
    repo: { list: () => Promise.resolve(REPOS) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
});

const REPOS: RepoList = { repos: [] };

const OPEN_IN: OpenInList = {
  items: [
    { id: "zed", kind: "editor", name: "Zed", hidden: false },
    { id: "finder", kind: "finder", name: "Finder", hidden: false },
  ],
  detected: true,
};

const PLATFORM = toolRepoId("platform");

const ADD = toolSummary({
  name: "clients/add",
  description: "Add a client to the list.",
  confirm: "always",
  trust: "changed",
  inputs: [
    toolInput("name", { description: "The name of the company" }),
    toolInput("seats", { type: "number", required: false, min: 1, max: 50 }),
    toolInput("plan", {
      type: "choice",
      required: false,
      default: "pro",
      options: ["free", "pro"],
    }),
    toolInput("welcome", {
      type: "switch",
      required: false,
      description: "Send the welcome email",
    }),
    toolInput("trial", { type: "switch", required: false }),
  ],
});

const FIND = toolSummary({
  name: "clients/find",
  confirm: "once",
  trust: "new",
  description: "Find a client by name.",
});

const BROKEN = toolSummary({
  name: "videos/fetch",
  confirm: "always",
  problem: {
    reason: "The header is not valid YAML.",
    line: 4,
    files: [".verdikt/tools/videos/fetch.sh"],
  },
});

const MINE = toolSummary({
  name: "tidy",
  level: "personal",
  repoName: null,
  file: "~/.verdikt/tools/tidy.sh",
  hiddenIn: ["platform"],
});

const GROUPS = toolGroups({ platform: [ADD, FIND, BROKEN] }, [MINE]);

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.groups.mockResolvedValue(GROUPS);
  host.lastCalls.mockResolvedValue({ calls: [] });
  host.flows.mockResolvedValue({ groups: [] });
  host.uses.mockResolvedValue({ uses: [] });
  host.get.mockResolvedValue(toolDetail(ADD));
  host.showFile.mockReturnValue(new Promise(() => undefined));
  host.remove.mockResolvedValue(null);
  host.copy.mockResolvedValue();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(800);
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
            <HeaderSlot name="actions" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/flows/tools/",
        component: ToolsListContainer,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/flows/tools/$",
        validateSearch: validateToolSearch,
        component: ToolDetailContainer,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    location: () => router.state.location,
    queryClient,
    unmount,
    user: userEvent.setup(),
  };
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function rowsOf(list: HTMLElement): (string | null)[] {
  return within(list)
    .getAllByRole("listitem")
    .map((row) => row.textContent);
}

it("lists the tools of each repo by folder, then the personal ones, with what each asks, what is wrong and when it last ran", async () => {
  host.lastCalls.mockResolvedValue({
    calls: [
      {
        repoId: PLATFORM,
        call: toolCall({ name: "clients/add", startedAt: hoursAgo(2) }),
      },
      {
        repoId: null,
        call: toolCall({ name: "tidy", startedAt: hoursAgo(5) }),
      },
    ],
  });
  renderAt("/flows/tools");

  const platform = await screen.findByRole("list", { name: "platform" });
  await waitFor(() => {
    expect(rowsOf(platform)).toEqual([
      "clients/2",
      "addAsks firstChangedAdd a client to the list.2h",
      "findAsks onceNewFind a client by name.Never",
      "videos/1",
      "fetchThe header is not valid YAML.Never",
    ]);
  });
  const personal = screen.getByRole("list", { name: "Personal" });
  expect(rowsOf(personal)).toEqual(["tidyHidden5h"]);
  expect(screen.getAllByText("Last run")).toHaveLength(1);
  expect(within(personal).getByText("Hidden")).toHaveAttribute(
    "title",
    "platform has a tool of this name, used there instead.",
  );
  expect(screen.getByRole("tab", { name: "Tools 4" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

it("folds a folder, and finds it folded on the way back to the list", async () => {
  const { user } = renderAt("/flows/tools");
  const folder = await screen.findByRole("button", { name: /^clients\// });
  expect(folder).toHaveAttribute("aria-expanded", "true");

  await user.click(folder);
  expect(folder).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("link", { name: /^add/ })).not.toBeInTheDocument();

  await user.click(screen.getByRole("link", { name: /^fetch/ }));
  await user.click(await screen.findByRole("link", { name: "Tools" }));
  const again = await screen.findByRole("button", { name: /^clients\// });
  expect(again).toHaveAttribute("aria-expanded", "false");
  await user.click(again);
  expect(await screen.findByRole("link", { name: /^add/ })).toBeVisible();
});

it("mounts only the rows on screen of a repo with 500 tools", async () => {
  host.groups.mockResolvedValue(
    toolGroups({
      platform: Array.from({ length: 500 }, (_, index) =>
        toolSummary({ name: `tool-${index}` }),
      ),
    }),
  );
  renderAt("/flows/tools");

  expect(await screen.findByRole("tab", { name: "Tools 500" })).toBeVisible();
  const list = screen.getByRole("list", { name: "platform" });
  await waitFor(() => {
    expect(within(list).getAllByRole("listitem").length).toBeGreaterThan(5);
  });
  expect(within(list).getAllByRole("listitem").length).toBeLessThan(60);
});

it("says that Tools live in a repository when none is connected, and offers to write one when there is no tool", async () => {
  host.groups.mockResolvedValue(toolGroups({}));
  const { queryClient } = renderAt("/flows/tools");
  expect(await screen.findByText("No repository connected")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add repository" })).toBeVisible();

  act(() => {
    queryClient.setQueryData(
      toolGroupsQuery().queryKey,
      toolGroups({ platform: [] }),
    );
  });
  expect(await screen.findByText("No tool yet")).toBeVisible();
  for (const link of screen.getAllByRole("link", { name: "New tool" })) {
    expect(link).toHaveAttribute("href", "/flows/tools/new");
  }
});

it("says when the tools could not be loaded", async () => {
  host.groups.mockRejectedValue(new Error("gone"));
  renderAt("/flows/tools");

  expect(
    await screen.findByText("Your tools could not be loaded."),
  ).toBeVisible();
});

it("opens the page of a tool from its row, with its form", async () => {
  const { user, location } = renderAt("/flows/tools");
  await user.click(await screen.findByRole("link", { name: /^add/ }));

  expect(
    await screen.findByRole("heading", { level: 1, name: "clients/add" }),
  ).toBeVisible();
  expect(location().pathname).toBe("/flows/tools/clients/add");
  expect(location().search).toEqual({ repo: PLATFORM });
  expect(host.get).toHaveBeenCalledWith({
    repoId: PLATFORM,
    name: "clients/add",
  });
  const form = screen.getByRole("form", { name: "Run clients/add" });
  const name = within(form).getByRole("textbox", { name: "name" });
  expect(name).toBeRequired();
  expect(name).toHaveAccessibleDescription("The name of the company");
  await user.type(name, "Northwind");
  expect(name).toHaveValue("Northwind");
  expect(
    within(form).getByRole("textbox", { name: "seats" }),
  ).toHaveAccessibleDescription("From 1 to 50");
  expect(
    within(form).getByRole("combobox", { name: "plan" }),
  ).toHaveTextContent("pro");
  const welcome = within(form).getByRole("switch", { name: "welcome" });
  expect(welcome).toHaveAccessibleDescription("Send the welcome email");
  expect(within(form).getByText("Send the welcome email")).toBeVisible();
  expect(
    within(form).getByRole("switch", { name: "trial" }),
  ).not.toHaveAttribute("aria-describedby");
  await user.click(welcome);
  expect(welcome).toBeChecked();
  expect(
    await within(form).findByText("Runs in ~/code/platform"),
  ).toBeVisible();
});

it("shows what changed in a script since it was last trusted, and who changed it", async () => {
  host.get.mockResolvedValue(
    toolDetail(ADD, {
      changedBy: "Ada",
      changedAt: "2026-11-02T10:00:00.000Z",
      approval: {
        fingerprint: "two",
        content: "--- clients/add.sh\necho two\n",
        holdsMore: false,
        loadsOutside: false,
        diff: {
          added: 1,
          removed: 1,
          lines: [
            { change: "removed", before: 1, after: null, text: "echo one" },
            { change: "added", before: null, after: 1, text: "echo two" },
          ],
          files: ["clients/_api.sh"],
        },
      },
    }),
  );
  renderAt(`/flows/tools/clients/add?repo=${PLATFORM}`);

  const change = await screen.findByRole("region", { name: /^What changed/ });
  expect(change).toHaveTextContent("since you last trusted it");
  expect(change).toHaveTextContent("clients/add.sh");
  expect(change).toHaveTextContent(/Ada, .*2/);
  expect(change).toHaveTextContent("echo one");
  expect(change).toHaveTextContent("echo two");
  expect(within(change).getByText("In clients/_api.sh")).toBeVisible();
});

it.each(["clients/100%", "clients/100%25", "is it live?", "a b#c&d=e+f"])(
  "opens the page of the tool named %s from its row, and again from its address",
  async (name) => {
    host.groups.mockResolvedValue(
      toolGroups({ platform: [toolSummary({ name }), ADD] }),
    );
    host.get.mockResolvedValue(toolDetail(toolSummary({ name })));
    const { user, location, unmount } = renderAt("/flows/tools");
    const row = name.slice(name.lastIndexOf("/") + 1);
    const link = await vi.waitFor(() => {
      const found = screen
        .getAllByRole("link")
        .find((candidate) => candidate.textContent.startsWith(row));
      if (found === undefined) throw new Error(`no row for ${row}`);
      return found;
    });
    await user.click(link);
    expect(
      await screen.findByRole("heading", { level: 1, name }),
    ).toBeVisible();
    expect(host.get).toHaveBeenCalledWith({ repoId: PLATFORM, name });

    const { href } = location();
    unmount();
    host.get.mockClear();
    renderAt(href);

    expect(
      await screen.findByRole("heading", { level: 1, name }),
    ).toBeVisible();
    expect(host.get).toHaveBeenCalledWith({ repoId: PLATFORM, name });
  },
);

it("says what is wrong with a tool and where, in place of its form", async () => {
  host.get.mockResolvedValue(toolDetail(BROKEN));
  renderAt("/flows/tools/videos/fetch");

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent("The header is not valid YAML.");
  expect(problem).toHaveTextContent(".verdikt/tools/videos/fetch.sh · line 4");
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it("copies what a tool is called, its command and its step from More actions", async () => {
  const { user } = renderAt("/flows/tools/clients/add");
  const more = await screen.findByRole("button", { name: "More actions" });
  const choose = async (label: string): Promise<void> => {
    await user.click(more);
    await user.click(await screen.findByRole("menuitem", { name: label }));
  };

  await choose("Copy name");
  await choose("Copy the command");
  await choose("Copy for a flow");

  expect(host.copy.mock.calls.flat()).toEqual([
    "clients/add",
    '"$VERDIKT_COMMAND" tool run clients/add --name <name>',
    "- tool: clients/add\n  with:\n    name: ${{ inputs.name }}\n",
  ]);
  await waitFor(() => {
    expect(host.notify).toHaveBeenLastCalledWith(
      "TOOL.STEP_COPIED",
      expect.anything(),
    );
  });
});

it("opens the script in the editor and shows it in Finder", async () => {
  const { user } = renderAt("/flows/tools/clients/add");
  await user.click(await screen.findByRole("button", { name: "Open in Zed" }));
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Show in Finder" }),
  );

  const file = {
    repoId: PLATFORM,
    name: "clients/add",
    file: ".verdikt/tools/clients/add.sh",
  };
  expect(host.showFile.mock.calls.flat()).toEqual([
    { ...file, with: "editor" },
    { ...file, with: "file-manager" },
  ]);
});

it("asks before it deletes a tool, then goes back to the list without it", async () => {
  const { user, location } = renderAt("/flows/tools/clients/add");
  await user.click(await screen.findByRole("button", { name: "More actions" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Delete this tool…" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Delete clients/add?",
  });
  expect(dialog).toHaveTextContent(
    ".verdikt/tools/clients/add.sh is deleted. This can't be undone.",
  );
  expect(host.remove).not.toHaveBeenCalled();
  host.groups.mockResolvedValue(toolGroups({ platform: [FIND] }));

  await user.click(within(dialog).getByRole("button", { name: /^Delete/ }));

  expect(await screen.findByRole("link", { name: /^find/ })).toBeVisible();
  expect(screen.queryByRole("link", { name: /^add/ })).not.toBeInTheDocument();
  expect(location().pathname).toBe("/flows/tools");
  expect(host.remove).toHaveBeenCalledWith({
    repoId: PLATFORM,
    name: "clients/add",
    file: ".verdikt/tools/clients/add.sh",
  });
});

it("says which flows use a tool before it is deleted", async () => {
  host.uses.mockResolvedValue({
    uses: [
      {
        repoId: PLATFORM,
        name: "clients/add",
        usedBy: ["client-report"],
        allowedIn: ["ship"],
      },
    ],
  });
  const { user } = renderAt("/flows/tools/clients/add");
  await user.click(await screen.findByRole("button", { name: "More actions" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Delete this tool…" }),
  );

  await waitFor(() => {
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "/client-report runs it and will fail. The agents of /ship can no longer use it. .verdikt/tools/clients/add.sh is deleted. This can't be undone.",
    );
  });
});

it("says a tool is gone and links back to the list, and Escape leaves the page too", async () => {
  const { user, location } = renderAt("/flows/tools/clients/gone");
  expect(await screen.findByText("This tool does not exist")).toBeVisible();
  await user.click(screen.getByRole("link", { name: "Back to the tools" }));
  expect(location().pathname).toBe("/flows/tools");

  await user.click(await screen.findByRole("link", { name: /^add/ }));
  await screen.findByRole("heading", { level: 1 });
  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => {
    expect(location().pathname).toBe("/flows/tools");
  });
});
