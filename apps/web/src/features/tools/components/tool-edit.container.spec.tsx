import type {
  GetToolInput,
  RunToolInput,
  TaskList,
  ToolCall,
  ToolCallChange,
  ToolDetail,
  ToolGroups,
  ToolRunAnswer,
} from "@repo/sdk";
import type { ToolConversation } from "@repo/sdk/task";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  toolCall,
  toolConversation,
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
import { ToolEditContainer } from "~/features/tools/tool-edit.container";
import { takeWake } from "~/lib/session-wake";
import { toolGroupsQuery } from "~/lib/tool-queries";
import { validateToolEditSearch } from "~/lib/tool-ref";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  get: vi.fn<(input: GetToolInput) => Promise<ToolDetail>>(),
  calls: vi.fn<() => Promise<{ calls: ToolCall[] }>>(),
  run: vi.fn<(input: RunToolInput) => Promise<ToolRunAnswer>>(),
  watchCall: vi.fn<() => AsyncGenerator<ToolCallChange>>(),
  tasks: vi.fn<() => Promise<TaskList>>(),
  archive: vi.fn<(input: { taskId: string }) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      get: (input) => host.get(input),
      calls: () => host.calls(),
      run: (input) => host.run(input),
      watchCall: () => Promise.resolve(host.watchCall()) as never,
    },
    task: {
      list: () => host.tasks(),
      archive: (input) => host.archive(input),
    },
  });
});

const PLATFORM = toolRepoId("platform");

const ADD = toolSummary({
  name: "clients/add",
  description: "Add a client to the list.",
  confirm: "always",
});

const EDIT = "/flows/tools/edit/clients/add";

const TALK = toolConversation();

const BESIDE = `${EDIT}?conversation=${TALK.task.id}`;

const ASK = "What should change in clients/add?";

function listOf(...toolConversations: ToolConversation[]): TaskList {
  return {
    tasks: [],
    automationRuns: [],
    flowConversations: [],
    toolConversations,
  };
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.groups.mockResolvedValue(toolGroups({ platform: [ADD] }));
  host.get.mockResolvedValue(toolDetail(ADD));
  host.calls.mockResolvedValue({ calls: [] });
  host.tasks.mockResolvedValue(listOf());
  host.archive.mockResolvedValue(null);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  const root = createRootRoute({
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
  const app = createRoute({
    getParentRoute: () => root,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    routeTree: root.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/edit/$",
          validateSearch: validateToolEditSearch,
          component: () => (
            <ToolEditContainer
              conversation={<p>Conversation</p>}
              script={<p>The script</p>}
            />
          ),
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/$",
          component: () => <p>Page of the tool</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/",
          component: () => <p>Tools list</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    user: userEvent.setup(),
    location: () => router.state.location,
    goTo: (address: string) =>
      act(async () => {
        router.history.push(address);
        await router.load();
      }),
    reread: (groups: ToolGroups) => {
      act(() => {
        queryClient.setQueryData(toolGroupsQuery().queryKey, groups);
      });
    },
  };
}

async function runButton(
  pane: HTMLElement,
  name: RegExp,
): Promise<HTMLElement> {
  const form = await within(pane).findByRole("form", {
    name: "Run clients/add",
  });
  return within(form).findByRole("button", { name });
}

function toolPane(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Tool" });
}

it("asks what should change while the tool has no conversation, and goes back on Escape unless something is typed", async () => {
  const { user, location } = renderAt(`${EDIT}?repo=${PLATFORM}`);

  const field = await screen.findByRole("textbox", { name: ASK });
  expect(field).toHaveFocus();
  expect(
    screen.getByText("Edits the script in your checkout. Nothing is pushed."),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Archive" }),
  ).not.toBeInTheDocument();

  await user.type(field, "x");
  await user.keyboard("{Escape}");
  expect(location().pathname).toBe(EDIT);
  await user.clear(field);
  await user.keyboard("{Escape}");
  expect(await screen.findByText("Page of the tool")).toBeVisible();
});

it("opens the last conversation on this tool, not the one of a tool of the same name elsewhere", async () => {
  const personal = toolConversation({
    repoId: null,
    task: { ...TALK.task, id: "0190a4c0-0000-7000-8000-0000000000f2" },
  });
  host.tasks.mockResolvedValue(listOf(personal, TALK));
  const { location } = renderAt(`${EDIT}?repo=${PLATFORM}`);

  expect(await screen.findByText("Conversation")).toBeVisible();
  expect(location().search).toEqual({
    repo: PLATFORM,
    conversation: TALK.task.id,
  });
  expect(takeWake(TALK.sessionId)).toBe(true);
});

it("asks for another change from New conversation, beside the last one", async () => {
  host.tasks.mockResolvedValue(listOf(TALK));
  const { user } = renderAt(BESIDE);

  await user.click(
    await screen.findByRole("link", { name: "New conversation" }),
  );

  expect(await screen.findByRole("textbox", { name: ASK })).toHaveFocus();
  expect(screen.queryByText("Conversation")).not.toBeInTheDocument();
});

it("archives the conversation on screen", async () => {
  host.tasks.mockResolvedValue(listOf(TALK));
  const { user } = renderAt(BESIDE);

  await user.click(await screen.findByRole("button", { name: "Archive" }));

  await vi.waitFor(() => {
    expect(host.archive).toHaveBeenCalledWith({ taskId: TALK.task.id });
  });
});

it("says that Claude is writing a tool that is not there yet, then shows it once it is", async () => {
  host.groups.mockResolvedValue(toolGroups({ platform: [] }));
  host.tasks.mockResolvedValue(
    listOf(toolConversation({ purpose: "new", status: "working" })),
  );
  const { reread } = renderAt(BESIDE);
  const pane = await toolPane();

  expect(
    await within(pane).findByText("Claude is writing the tool…"),
  ).toBeVisible();
  expect(screen.getByText("Conversation")).toBeVisible();
  expect(
    screen.queryByRole("link", { name: "New conversation" }),
  ).not.toBeInTheDocument();

  reread(toolGroups({ platform: [ADD] }));

  expect(await runButton(pane, /^Run/u)).toBeVisible();
  expect(within(pane).getByText("Claude is at work…")).toBeVisible();
  expect(within(pane).getByText("Add a client to the list.")).toBeVisible();
  expect(within(pane).getByText("Before each run by an agent")).toBeVisible();
});

it("runs the tool while Claude works, with the trust held in this conversation", async () => {
  const fresh = { ...ADD, trust: "new" } as const;
  host.groups.mockResolvedValue(toolGroups({ platform: [fresh] }));
  host.get.mockResolvedValue(toolDetail(fresh));
  host.tasks.mockResolvedValue(listOf(toolConversation({ status: "working" })));
  const call = toolCall({ name: ADD.name });
  host.run.mockResolvedValue({ answer: { kind: "started", callId: call.id } });
  host.watchCall.mockImplementation(async function* watched() {
    yield await Promise.resolve({ call, lines: [], dropped: 0, next: 0 });
  });
  const { user } = renderAt(BESIDE);
  const pane = await toolPane();

  const button = await runButton(pane, /^Trust and run/u);
  await vi.waitFor(() => {
    expect(button).toBeEnabled();
  });
  await user.click(button);

  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledWith(
      expect.objectContaining({
        repoId: PLATFORM,
        name: ADD.name,
        trusts: true,
        conversationId: TALK.task.id,
      }),
    );
  });
  expect(host.get).toHaveBeenCalledWith({
    repoId: PLATFORM,
    name: ADD.name,
    conversationId: TALK.task.id,
  });
});

it("reads as trusted what the conversation still trusts, whatever the list says", async () => {
  host.groups.mockResolvedValue(
    toolGroups({ platform: [{ ...ADD, trust: "changed" }] }),
  );
  host.tasks.mockResolvedValue(listOf(TALK));
  renderAt(BESIDE);
  const pane = await toolPane();

  expect(await within(pane).findByText("Checked, no problem")).toBeVisible();
  expect(await runButton(pane, /^Run/u)).toBeEnabled();
  expect(within(pane).queryByText("Changed")).not.toBeInTheDocument();
});

it("keeps what was typed, the result and the form while Claude repairs the header", async () => {
  const asked = toolSummary({
    name: ADD.name,
    inputs: [toolInput("email")],
  });
  const broken = toolSummary({
    name: ADD.name,
    problem: { line: 2, reason: "this line is not YAML", files: [] },
  });
  host.groups.mockResolvedValue(toolGroups({ platform: [asked] }));
  host.get.mockResolvedValue(toolDetail(asked));
  host.tasks.mockResolvedValue(listOf(TALK));
  const call = toolCall({ name: ADD.name });
  host.run.mockResolvedValue({ answer: { kind: "started", callId: call.id } });
  host.watchCall.mockImplementation(async function* watched() {
    yield await Promise.resolve({ call, lines: [], dropped: 0, next: 0 });
  });
  const { user, reread } = renderAt(BESIDE);
  const pane = await toolPane();
  const button = await runButton(pane, /^Run/u);
  await user.type(within(pane).getByRole("textbox"), "ada@acme.co");
  await vi.waitFor(() => {
    expect(button).toBeEnabled();
  });
  await user.click(button);
  expect(await within(pane).findByText("Passed")).toBeVisible();

  reread(toolGroups({ platform: [broken] }));

  expect(await within(pane).findByText(/this line is not YAML/u)).toBeVisible();
  expect(within(pane).getByRole("textbox")).toHaveValue("ada@acme.co");
  expect(within(pane).getByText("Passed")).toBeVisible();
  expect(await runButton(pane, /^Run/u)).toBeDisabled();

  reread(toolGroups({ platform: [asked] }));

  await vi.waitFor(async () => {
    expect(await runButton(pane, /^Run/u)).toBeEnabled();
  });
  expect(within(pane).getByRole("textbox")).toHaveValue("ada@acme.co");
});

it("shares nothing between two tools of the same name", async () => {
  const personal = toolSummary({ name: ADD.name, level: "personal" });
  host.groups.mockResolvedValue(toolGroups({ platform: [ADD] }, [personal]));
  const { user, goTo } = renderAt(`${EDIT}?repo=${PLATFORM}&conversation=new`);
  await user.type(await screen.findByRole("textbox", { name: ASK }), "faster");
  await user.type(
    await screen.findByRole("textbox", { name: "Arguments" }),
    "--all",
  );

  await goTo(`${EDIT}?repo=personal&conversation=new`);

  expect(await screen.findByRole("textbox", { name: ASK })).toHaveValue("");
  expect(screen.getByRole("textbox", { name: "Arguments" })).toHaveValue("");
});

it("shows the script in place of the form", async () => {
  host.tasks.mockResolvedValue(listOf(TALK));
  const { user } = renderAt(BESIDE);
  const pane = await toolPane();

  await user.click(await within(pane).findByRole("button", { name: "Script" }));

  expect(within(pane).getByText("The script")).toBeVisible();
  expect(within(pane).queryByRole("form")).not.toBeInTheDocument();
});

it("says that no tool has the name of the address", async () => {
  renderAt("/flows/tools/edit/nothing/here");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("link", { name: "Back to the tools" })).toBeVisible();
});
