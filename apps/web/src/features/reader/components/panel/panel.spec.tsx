import { ORPCError } from "@orpc/client";
import type {
  DeleteDocumentInput,
  Document,
  DocumentList,
  FileRead,
  Task,
  TaskRuns,
} from "@repo/sdk";
import type { ShortcutFired } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { resetStores } from "~/__tests__/resettable-stores";
import { preferencesShowing } from "~/__tests__/server-state";
import { listOfVersions, runOfVariants } from "~/__tests__/versioned-documents";
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { Panel } from "~/features/reader/components/panel/panel";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import { ReopenTabContainer } from "~/features/reader/reopen-tab.container";
import { OpenFileContainer } from "~/features/shortcuts/open-file.container";
import type { AskedShortcut } from "~/lib/host";
import { documentListQuery, taskListQuery } from "~/lib/host-queries";
import { keepTabsInTheirTask } from "~/lib/panel-owner";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";
import { memoryOf } from "~/lib/task-panels";

type PathInput = { taskId: string; path: string };

type Heard = (request: EngineRequest, answer: () => Promise<boolean>) => void;

const host = vi.hoisted(() => ({
  variantDocuments: [],
  runs: vi.fn<() => Promise<TaskRuns>>(),
  documents: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  delete: vi.fn<(input: DeleteDocumentInput) => Promise<null>>(),
  readFile: vi.fn<(input: PathInput) => Promise<FileRead>>(),
  shortcuts: new Set<(fired: AskedShortcut) => void>(),
  typingReady: vi.fn<() => void>(),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {
      team: { documentPath: () => Promise.resolve({ path: null }) },
      server: { get: () => Promise.resolve({ connections: [], shown: null }) },
      preference: { get: () => Promise.resolve(preferencesShowing(null)) },
      flow: { taskRuns: () => host.runs() },
      document: {
        sharing: () => Promise.resolve({ items: [] }),
        list: (input: unknown) => host.documents(input),
        readFile: (input: PathInput) => host.readFile(input),
        delete: (input: DeleteDocumentInput) => host.delete(input),
        listFiles: () =>
          Promise.resolve({
            files: ["README.md", "src/api/router.ts"],
            truncated: false,
            next: 1,
          }),
        checkPaths: ({ paths }: { paths: string[] }) =>
          Promise.resolve({
            paths: paths.map((path) => ({ path, kind: null })),
          }),
      },
      openIn: {
        list: () =>
          Promise.resolve({
            items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
            detected: true,
          }),
        openFile: () =>
          Promise.resolve({ outcome: "opened", name: "Zed", shown: null }),
      },
    },
    {
      typingReady: host.typingReady,
      onShortcut: (listener: (fired: AskedShortcut) => void) => {
        host.shortcuts.add(listener);
        return () => {
          host.shortcuts.delete(listener);
        };
      },
    },
  );
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const BRANCH = "alex/fix-the-login";
const FOLDER = ".verdikt/tasks/fix-the-login";
const PLAN_PATH = `${FOLDER}/plan.md`;
const NOTES_PATH = `${FOLDER}/notes.md`;
const NOW = "2026-11-15T10:00:00.000Z";

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: BRANCH,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/Users/someone/worktrees/fix-the-login",
    failure: null,
  },
  state: "on",
};

const MINUTE = 60_000;

let DOCUMENTS: Document[] = [];

let heard: Heard | null = null;

type PanelRouter = ReturnType<typeof createRouter>;

let router: PanelRouter;

const FILES: Record<string, string> = {
  [PLAN_PATH]: "# The plan\n\nReproduce it first.\n",
  [NOTES_PATH]: "# Notes\n\nNothing yet.\n",
  [`${FOLDER}/task.md`]: "Fix the login on Safari.\n",
  [`${FOLDER}/page.html`]: "<h1>Rate limits</h1>\n",
  "src/api/router.ts": "export const router = 1;\n",
  "docs/rate-limits.md": "# Rate limits\n\nOne bucket per key.\n",
};

function document(name: string, modifiedAt: string): Document {
  return {
    name,
    path: `${FOLDER}/${name}`,
    kind: name.endsWith(".html") ? "html" : "markdown",
    title: name,
    excerpt: "",
    modifiedAt,
    initialPrompt: name === "task.md",
    fingerprint: null,
  };
}

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE).toISOString();
}

function fileRead(path: string): FileRead {
  const content = FILES[path];
  if (content === undefined) return null;
  return {
    kind: path.endsWith(".md")
      ? "markdown"
      : path.endsWith(".html")
        ? "html"
        : "text",
    size: content.length,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content,
    fingerprint: `${path}@${content.length}`,
    tooLarge: false,
  };
}

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public postMessage(request: EngineRequest): void {
    const answer = () =>
      this.handle(request).then((reply) =>
        this.dispatchEvent(
          new MessageEvent("message", { data: reply.response }),
        ),
      );
    if (heard === null) void answer();
    else heard(request, answer);
  }

  public terminate(): void {}
}

function search(values: Record<string, unknown>): string {
  return Object.entries(values)
    .map(
      ([key, value]) =>
        `${key}=${encodeURIComponent(typeof value === "string" ? value : JSON.stringify(value))}`,
    )
    .join("&");
}

function openPanel(query = "", task: Task = TASK) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [task],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  queryClient.setQueryDefaults(["document"], { staleTime: Infinity });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <PanelSlotProvider>
          <div role="toolbar" aria-label="Panel row">
            <PanelSlot />
          </div>
          <Outlet />
        </PanelSlotProvider>
        <ToasterMount />
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    validateSearch: validatePanelSearch,
    search: { middlewares: panelSearchMiddlewares },
    beforeLoad: ({ params, search: arrived, cause, preload, location }) => {
      const taskId: unknown = Reflect.get(params, "taskId");
      const next = keepTabsInTheirTask({
        taskId: typeof taskId === "string" ? taskId : null,
        sessionId: null,
        screen: undefined,
        search: arrived,
        cause,
        preload,
        entry: location.state.key,
      });
      if (next !== null) {
        throw redirect({ to: ".", search: next, replace: true });
      }
    },
    component: () => (
      <>
        <OpenFileContainer />
        <ReopenTabContainer />
        <Panel />
        <Outlet />
      </>
    ),
  });
  router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/work",
        }),
        createRoute({ getParentRoute: () => app, path: "/missing" }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [
        `/tasks/${TASK_ID}/work${query === "" ? "" : `?${query}`}`,
      ],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return queryClient;
}

function row(): HTMLElement {
  return screen.getByRole("toolbar", { name: "Panel row" });
}

function handledFirst(event: KeyboardEvent): void {
  event.preventDefault();
}

function press(id: ShortcutFired["id"], index = 0): void {
  act(() => {
    for (const listener of host.shortcuts) listener({ id, index });
  });
}

function locationSearch(): Record<string, unknown> {
  return router.state.location.search;
}

function notesOnlyThisTest(text: string): string {
  const before = FILES[NOTES_PATH] ?? "";
  onTestFinished(() => {
    FILES[NOTES_PATH] = before;
  });
  FILES[NOTES_PATH] = text;
  return text;
}

function watchParses(held: string | null) {
  const texts: string[] = [];
  const answered: string[] = [];
  const waiting: (() => void)[] = [];
  heard = (request, answer) => {
    if (request.kind !== "parse") {
      void answer();
      return;
    }
    texts.push(request.text);
    const send = () => {
      void answer().then(() => {
        answered.push(request.text);
      });
    };
    if (request.text === held) waiting.push(send);
    else send();
  };
  return {
    texts,
    answered,
    release: () => {
      for (const send of waiting.splice(0)) send();
    },
  };
}

function filledWhenSelected(tab: HTMLElement): boolean[] {
  const filled: boolean[] = [];
  const watch = new MutationObserver(() => {
    if (tab.getAttribute("aria-selected") !== "true") return;
    const reader = screen.queryByRole("document", { name: "notes.md" });
    filled.push(
      reader !== null &&
        within(reader).queryByRole("heading", { level: 1, name: "Notes" }) !==
          null,
    );
    watch.disconnect();
  });
  watch.observe(tab, { attributeFilter: ["aria-selected"] });
  return filled;
}

beforeAll(async () => {
  await import("~/features/reader/components/panel/tab-reader");
}, 60_000);

beforeEach(() => {
  resetStores();
  DOCUMENTS = [document("plan.md", ago(31)), document("task.md", ago(125))];
  host.documents.mockReset();
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: DOCUMENTS,
  });
  host.runs.mockReset();
  host.runs.mockResolvedValue({ runs: [] });
  host.delete.mockReset();
  host.delete.mockResolvedValue(null);
  host.readFile.mockReset();
  host.readFile.mockImplementation(({ path }) =>
    Promise.resolve(fileRead(path)),
  );
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(620);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  heard = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the list", () => {
  it("lists the task's documents, the most recently written first, with their age, under the branch it is on", async () => {
    openPanel();

    const list = await screen.findByRole("list", { name: "Artifacts" });
    const items = await within(list).findAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "plan.md31m",
      "task.md2h",
    ]);
    expect(screen.getByText("Artifacts")).toBeInTheDocument();
    expect(screen.getByText("2", { exact: true })).toBeInTheDocument();
    expect(row()).toHaveTextContent(BRANCH);
    expect(
      within(row()).getByRole("button", { name: "Copy branch name" }),
    ).toBeInTheDocument();
    expect(host.documents).toHaveBeenCalledWith({ taskId: TASK_ID });
  });

  it("lists no document, rather than load forever, when the worktree could not be created", async () => {
    openPanel("", {
      ...TASK,
      worktree: {
        kind: "worktree",
        status: "failed",
        path: null,
        failure: null,
      },
    });

    expect(
      await screen.findByText(/No documents yet\. Your agents write them to/),
    ).toBeVisible();
    expect(host.documents).not.toHaveBeenCalled();
  });

  it("says where Claude writes documents when there are none yet", async () => {
    host.documents.mockResolvedValue({ variantDocuments: [], documents: [] });
    openPanel();

    expect(
      await screen.findByText(/No documents yet\. Your agents write them to/),
    ).toHaveTextContent(
      "No documents yet. Your agents write them to .verdikt/tasks/.",
    );
  });

  it("says when the task's documents could not be loaded", async () => {
    host.documents.mockRejectedValue(new Error("gone"));
    openPanel();

    expect(
      await screen.findByText("Files could not be loaded."),
    ).toBeInTheDocument();
  });

  it("shows nothing outside a task", async () => {
    openPanel();
    await screen.findByRole("list", { name: "Artifacts" });

    await router.navigate({ to: "/missing" as never });

    await vi.waitFor(() => {
      expect(
        screen.queryByRole("list", { name: "Artifacts" }),
      ).not.toBeInTheDocument();
    });
    expect(row()).toHaveTextContent("");
  });
});

describe("the tabs", () => {
  it("opens a task document in a tab in place of the list, and reads it", async () => {
    openPanel();
    const list = await screen.findByRole("list", { name: "Artifacts" });

    fireEvent.click(
      await within(list).findByRole("link", { name: /plan\.md/ }),
    );

    const tabs = await screen.findByRole("tablist", { name: "Open files" });
    expect(within(tabs).getByRole("tab", { name: "plan.md" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "The plan" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Artifacts" }),
    ).not.toBeInTheDocument();
    expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    expect(
      within(row()).getByRole("button", { name: "Open a file" }),
    ).toBeInTheDocument();
    expect(host.readFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: PLAN_PATH,
    });
  });

  it("brings the list back when the last tab closes, with every key out of the URL", async () => {
    openPanel(search({ tabs: [PLAN_PATH], doc: PLAN_PATH, at: "the-plan" }));
    await screen.findByRole("tablist", { name: "Open files" });

    fireEvent.click(screen.getByLabelText("Close plan.md"));

    expect(
      await screen.findByRole("list", { name: "Artifacts" }),
    ).toBeInTheDocument();
    expect(locationSearch()).toEqual({});
  });

  it("remembers for the task that its last tab was closed", async () => {
    openPanel(search({ tabs: [PLAN_PATH], doc: PLAN_PATH }));
    await screen.findByRole("tablist", { name: "Open files" });
    expect(memoryOf(TASK_ID)?.tabs.map((tab) => tab.path)).toEqual([PLAN_PATH]);

    fireEvent.click(screen.getByLabelText("Close plan.md"));
    await screen.findByRole("list", { name: "Artifacts" });

    expect(memoryOf(TASK_ID)).toMatchObject({ tabs: [], active: null });
  });

  it("closes a tab on a middle click, and shows the one that takes its place", async () => {
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH }));
    const tab = await screen.findByRole("tab", { name: "plan.md" });

    fireEvent(tab, new MouseEvent("auxclick", { bubbles: true, button: 1 }));

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [NOTES_PATH], doc: NOTES_PATH });
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Notes" }),
    ).toBeInTheDocument();
  });

  it("reads a task document again when the list says it was written since", async () => {
    const queryClient = openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    await vi.waitFor(() => {
      expect(
        queryClient.getQueryData(documentListQuery(TASK_ID).queryKey),
      ).toBeDefined();
    });
    const before = FILES[PLAN_PATH] ?? "";
    onTestFinished(() => {
      FILES[PLAN_PATH] = before;
    });
    FILES[PLAN_PATH] = "# The new plan\n";

    queryClient.setQueryData(documentListQuery(TASK_ID).queryKey, {
      variantDocuments: [],
      documents: [document("plan.md", ago(0)), DOCUMENTS[1]].flatMap((listed) =>
        listed === undefined ? [] : [listed],
      ),
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "The new plan" }),
    ).toBeInTheDocument();
  });

  it("reads every open tab before it is first shown", async () => {
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH }));

    await vi.waitFor(() => {
      expect(host.readFile).toHaveBeenCalledWith({
        taskId: TASK_ID,
        path: NOTES_PATH,
      });
    });
    expect(
      screen.queryByRole("heading", { name: "Notes" }),
    ).not.toBeInTheDocument();
  });

  it("parses a tab never shown before ahead, and shows its document in the very frame it is selected", async () => {
    const notes = notesOnlyThisTest(
      "# Notes\n\nFound while the plan was read.\n",
    );
    const parses = watchParses(null);
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    await vi.waitFor(() => {
      expect(parses.texts).toContain(notes);
    });
    const tab = screen.getByRole("tab", { name: "notes.md" });
    const shown = filledWhenSelected(tab);

    fireEvent.click(tab);

    await vi.waitFor(() => {
      expect(shown).toEqual([true]);
    });
    expect(parses.texts.filter((text) => text === notes)).toHaveLength(1);
  });

  it("shows a tab whose reader was hidden before its parse came back with its document in the very frame it is selected", async () => {
    const notes = notesOnlyThisTest("# Notes\n\nRead before it was parsed.\n");
    const parses = watchParses(notes);
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: NOTES_PATH }));
    await screen.findByRole("button", { name: "Copy path notes.md" });
    await vi.waitFor(() => {
      expect(parses.texts).toContain(notes);
    });
    fireEvent.click(screen.getByRole("tab", { name: "plan.md" }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    expect(
      screen.getByRole("button", { name: "Copy path notes.md", hidden: true }),
    ).not.toBeVisible();
    parses.release();
    await vi.waitFor(() => {
      expect(parses.answered).toContain(notes);
    });
    const tab = screen.getByRole("tab", { name: "notes.md" });
    const shown = filledWhenSelected(tab);

    fireEvent.click(tab);

    await vi.waitFor(() => {
      expect(shown).toEqual([true]);
    });
  });

  it("gives each tab back its view when it is shown again", async () => {
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    fireEvent.click(
      screen.getByRole("button", { name: "Source", pressed: false }),
    );
    expect(
      await screen.findByRole("document", { name: "plan.md, source" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "notes.md" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Notes" }),
    ).toBeInTheDocument();
    expect(locationSearch()).toEqual({
      tabs: [PLAN_PATH, NOTES_PATH],
      doc: NOTES_PATH,
    });
    fireEvent.click(screen.getByRole("tab", { name: "plan.md" }));

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({
        tabs: [PLAN_PATH, NOTES_PATH],
        doc: PLAN_PATH,
        dv: "source",
      });
    });
  });
});

function cached(queryClient: QueryClient): DocumentList {
  const key = documentListQuery(TASK_ID).queryKey;
  return (
    queryClient.getQueryData(key) ?? { variantDocuments: [], documents: [] }
  );
}

function listedPaths(queryClient: QueryClient): string[] {
  return cached(queryClient).documents.map((listed) => listed.path);
}

describe("a .md of the worktree outside the task folder", () => {
  it("opens to read, with no way to add it to the documents, which are the files of the task folder", async () => {
    openPanel(search({ doc: "docs/rate-limits.md" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Rate limits" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add to artifacts" }),
    ).not.toBeInTheDocument();
  });
});

describe("a tab", () => {
  it("shows a .md rendered, with the view switch", async () => {
    openPanel(search({ doc: PLAN_PATH }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "The plan" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
  });

  it("shows an .html in a frame, and as its source when asked", async () => {
    openPanel(search({ doc: `${FOLDER}/page.html` }));

    await screen.findByTitle("page.html");
    const views = within(screen.getByRole("group", { name: "View" }));
    fireEvent.click(views.getByRole("button", { name: "Source" }));

    expect(
      await screen.findByRole("document", { name: "page.html, source" }),
    ).toHaveTextContent("<h1>Rate limits</h1>");
    expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();
  });

  it("shows code read only, as a file of the worktree", async () => {
    openPanel(search({ doc: "src/api/router.ts", lines: "1" }));

    expect(
      await screen.findByRole("document", { name: "router.ts, source" }),
    ).toHaveTextContent("export const router = 1;");
    expect(
      screen.getByRole("button", { name: "Copy path src/api/router.ts" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Line 1")).toBeInTheDocument();
  });

  it("leaves out without a word a tab whose file is missing at its first read, and shows the one beside it", async () => {
    openPanel(search({ tabs: ["gone.md", PLAN_PATH], doc: "gone.md" }));

    expect(
      await screen.findByRole("document", { name: "plan.md" }),
    ).toBeInTheDocument();
    expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    expect(memoryOf(TASK_ID)?.tabs.map((tab) => tab.path)).toEqual([PLAN_PATH]);
    expect(screen.queryByText(/is not in this task/)).not.toBeInTheDocument();
  });

  it("says a file read before is no longer in this task, and offers to close its tab", async () => {
    const queryClient = openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("document", { name: "plan.md" });

    host.readFile.mockResolvedValue(null);
    act(() => {
      void queryClient.invalidateQueries({
        predicate: (query) =>
          JSON.stringify(query.queryKey).includes(PLAN_PATH),
      });
    });

    expect(
      await screen.findByText("plan.md is not in this task"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close tab" }));

    expect(
      await screen.findByRole("list", { name: "Artifacts" }),
    ).toBeInTheDocument();
  });

  it.each([
    [
      "a file Verdikt does not show",
      { kind: "other", content: null, fingerprint: null },
    ],
    ["a file over 5 MB", { tooLarge: true, content: null, fingerprint: null }],
  ])("says %s cannot be shown here", async (_, file) => {
    host.readFile.mockResolvedValue({
      kind: "text",
      size: 10,
      modifiedAt: NOW,
      tooLarge: false,
      ...file,
    } as FileRead);
    openPanel(search({ doc: "logo.png" }));

    expect(
      await screen.findByText("logo.png cannot be shown here"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Close tab" }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Open in Zed" }),
    ).toBeInTheDocument();
  });

  it("says when the file could not be read", async () => {
    host.readFile.mockRejectedValue(new Error("gone"));
    openPanel(search({ doc: PLAN_PATH }));

    expect(
      await screen.findByText("Files could not be loaded."),
    ).toBeInTheDocument();
  });
});

describe("the keys and the full page", () => {
  it("closes the tab on display on ⌘W, and does nothing without a tab", async () => {
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: NOTES_PATH }));
    await screen.findByRole("heading", { level: 1, name: "Notes" });

    press("close-tab");

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    });
    expect(
      await screen.findByRole("tab", { name: "plan.md", selected: true }),
    ).toBeInTheDocument();
    press("close-tab");
    expect(
      await screen.findByRole("list", { name: "Artifacts" }),
    ).toBeInTheDocument();
    press("close-tab");
    press("show-file-full-page");
    expect(locationSearch()).toEqual({});
  });

  it("leaves the tab and the find bar alone on ⌘W and ⌘F while a terminal has focus, but closes the tab when the user chose it by name", async () => {
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: NOTES_PATH }));
    await screen.findByRole("heading", { level: 1, name: "Notes" });
    const terminal = window.document.createElement("main");
    terminal.dataset.terminalView = "";
    const field = window.document.createElement("textarea");
    terminal.append(field);
    window.document.body.append(terminal);
    field.focus();

    press("close-tab");
    press("find");

    expect(locationSearch()).toEqual({
      tabs: [PLAN_PATH, NOTES_PATH],
      doc: NOTES_PATH,
    });
    expect(screen.queryByRole("search")).not.toBeInTheDocument();

    act(() => {
      for (const listener of host.shortcuts) {
        listener({ id: "close-tab", index: 0, chosen: true });
      }
    });
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    });
    terminal.remove();
  });

  it("goes from tab to tab, around the ends, and to a tab by its number", async () => {
    const tabs = [PLAN_PATH, NOTES_PATH];
    openPanel(search({ tabs, doc: PLAN_PATH, at: "rollout" }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    press("previous-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs, doc: NOTES_PATH });
    });
    press("next-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs, doc: PLAN_PATH, at: "rollout" });
    });
    press("go-to-tab", 8);
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs, doc: NOTES_PATH });
    });
    press("go-to-tab", 5);
    expect(locationSearch()).toEqual({ tabs, doc: NOTES_PATH });
    press("go-to-tab", 0);
    await vi.waitFor(() => {
      expect(locationSearch()).toMatchObject({ doc: PLAN_PATH });
    });
  });

  it("reopens the closed tabs one by one where they were, the last closed first, with their view", async () => {
    openPanel(
      search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH, dv: "source" }),
    );
    await screen.findByRole("tab", { name: "plan.md", selected: true });
    press("reopen-tab");
    press("close-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [NOTES_PATH], doc: NOTES_PATH });
    });
    await screen.findByRole("tab", { name: "notes.md", selected: true });
    press("close-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({});
    });

    press("reopen-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [NOTES_PATH], doc: NOTES_PATH });
    });
    press("reopen-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({
        tabs: [PLAN_PATH, NOTES_PATH],
        doc: PLAN_PATH,
        dv: "source",
      });
    });
    press("reopen-tab");
    expect(locationSearch()).toMatchObject({ tabs: [PLAN_PATH, NOTES_PATH] });
  });

  it("passes over a closed tab the user opened again", async () => {
    const tabs = [PLAN_PATH, NOTES_PATH];
    openPanel(search({ tabs, doc: NOTES_PATH }));
    await screen.findByRole("heading", { level: 1, name: "Notes" });
    press("close-tab");
    await vi.waitFor(() => {
      expect(locationSearch()).toMatchObject({ tabs: [PLAN_PATH] });
    });
    await act(() =>
      router.navigate({ to: ".", search: { tabs, doc: PLAN_PATH } as never }),
    );

    press("reopen-tab");

    expect(locationSearch()).toMatchObject({ tabs, doc: PLAN_PATH });
  });

  it("opens the + on ⌘T with the cursor in its search, and gives the focus back on Escape", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    const field = window.document.createElement("textarea");
    window.document.body.append(field);
    field.focus();

    press("open-file");

    const files = await screen.findByRole("dialog", {
      name: "Files of the task",
    });
    const searchField = within(files).getByRole("combobox");
    await vi.waitFor(() => {
      expect(searchField).toHaveFocus();
      expect(host.typingReady).toHaveBeenCalled();
    });
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(field).toHaveFocus();
    });
    field.remove();
  });

  it("puts the cursor in the list's search on ⌘T when no tab is open", async () => {
    openPanel();
    const searchField = await screen.findByRole("combobox");

    press("open-file");

    await vi.waitFor(() => {
      expect(searchField).toHaveFocus();
    });
    expect(host.typingReady).toHaveBeenCalled();
  });

  it("turns the file on display to its source and back on ⌥⌘U", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    press("switch-view");
    await vi.waitFor(() => {
      expect(locationSearch()).toMatchObject({ dv: "source" });
    });
    press("switch-view");
    await vi.waitFor(() => {
      expect(locationSearch()).not.toHaveProperty("dv");
    });
  });

  it("opens and leaves the full page on ⇧⌘↵ and from its button", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    press("show-file-full-page");

    expect(
      await within(row()).findByRole("button", {
        name: "Full page",
        pressed: true,
      }),
    ).toBeInTheDocument();
    expect(locationSearch()).toMatchObject({ full: true });
    fireEvent.click(within(row()).getByRole("button", { name: "Full page" }));
    expect(
      await within(row()).findByRole("button", {
        name: "Full page",
        pressed: false,
      }),
    ).toBeInTheDocument();
    expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
  });

  it("leaves the full page on Esc, unless a menu or a drag has had it first", async () => {
    openPanel(search({ doc: PLAN_PATH, full: true }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    window.addEventListener("keydown", handledFirst, {
      capture: true,
      once: true,
    });

    fireEvent.keyDown(window.document.body, { key: "Escape" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(locationSearch()).toMatchObject({ full: true });
    fireEvent.keyDown(window.document.body, { key: "Escape" });

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    });
  });

  it("leaves Esc alone in the panel", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    expect(fireEvent.keyDown(window.document.body, { key: "Escape" })).toBe(
      true,
    );
  });

  it("claims Esc before the screen under the full page sees it", async () => {
    const screenSaw = vi.fn<(handled: boolean) => void>();
    const onScreenKey = (event: KeyboardEvent): void => {
      screenSaw(event.defaultPrevented);
    };
    window.addEventListener("keydown", onScreenKey);
    onTestFinished(() => {
      window.removeEventListener("keydown", onScreenKey);
    });
    openPanel(search({ doc: PLAN_PATH, full: true }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    fireEvent.keyDown(window.document.body, { key: "Escape" });

    expect(screenSaw).toHaveBeenCalledExactlyOnceWith(true);
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    });
  });

  it("puts the focus in the reader when the full page opens", async () => {
    openPanel(search({ tabs: [NOTES_PATH, PLAN_PATH], doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    press("show-file-full-page");

    await vi.waitFor(() => {
      expect(screen.getByRole("document", { name: "plan.md" })).toHaveFocus();
    });
  });

  it("leaves the focus where it is when another tab shows in the full page", async () => {
    openPanel(search({ tabs: [NOTES_PATH, PLAN_PATH], doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    press("show-file-full-page");
    await vi.waitFor(() => {
      expect(screen.getByRole("document", { name: "plan.md" })).toHaveFocus();
    });
    const notes = screen.getByRole("tab", { name: "notes.md" });

    act(() => {
      notes.focus();
    });
    fireEvent.click(notes);

    await screen.findByRole("heading", { level: 1, name: "Notes" });
    expect(notes).toHaveFocus();
  });

  it("leaves the full page when its last tab closes", async () => {
    openPanel(search({ doc: PLAN_PATH, full: true }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    fireEvent.click(screen.getByLabelText("Close plan.md"));

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({});
    });
  });

  it("moves a tab from its menu to the full page", async () => {
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    fireEvent.contextMenu(screen.getByRole("tab", { name: "notes.md" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Open full page" }),
    );

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({
        tabs: [PLAN_PATH, NOTES_PATH],
        doc: NOTES_PATH,
        full: true,
      });
    });
  });
});

function openMoreActions(): void {
  fireEvent.pointerDown(screen.getByRole("button", { name: "More actions" }), {
    button: 0,
    ctrlKey: false,
  });
}

function confirmDelete(name = "plan.md"): void {
  const dialog = screen.getByRole("dialog", { name: `Delete ${name}?` });
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));
}

describe("deleting a document", () => {
  it("deletes a document from its header menu after a confirmation, closes its tab and drops it from the list at once", async () => {
    const queryClient = openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    host.documents.mockReturnValue(new Promise(() => undefined));

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));

    expect(
      await screen.findByText(
        "It is deleted from the task's folder. This can't be undone.",
      ),
    ).toBeInTheDocument();
    expect(host.delete).not.toHaveBeenCalled();

    confirmDelete();

    await vi.waitFor(() => {
      expect(host.delete).toHaveBeenCalledWith({
        taskId: TASK_ID,
        paths: [PLAN_PATH],
      });
    });
    expect(listedPaths(queryClient)).toEqual([`${FOLDER}/task.md`]);
    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({});
    });
  });

  it("deletes nothing when the confirmation is cancelled", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(host.delete).not.toHaveBeenCalled();
    expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
  });

  it("offers no Delete for the initial prompt, a file of the worktree, nor before the list is known", async () => {
    const list = Promise.withResolvers<DocumentList>();
    host.documents.mockReturnValue(list.promise);
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    expect(
      screen.queryByRole("button", { name: "More actions" }),
    ).not.toBeInTheDocument();
    list.resolve({ variantDocuments: [], documents: DOCUMENTS });
    expect(
      await screen.findByRole("button", { name: "More actions" }),
    ).toBeInTheDocument();

    for (const path of [`${FOLDER}/task.md`, "src/api/router.ts"]) {
      await act(() => router.navigate({ to: ".", search: { doc: path } }));
      await vi.waitFor(() => {
        expect(
          screen.queryByRole("button", { name: "More actions" }),
        ).not.toBeInTheDocument();
      });
    }
  });

  it("deletes a document from its row's menu in the list", async () => {
    const queryClient = openPanel();
    const list = await screen.findByRole("list", { name: "Artifacts" });
    host.documents.mockReturnValue(new Promise(() => undefined));

    fireEvent.contextMenu(within(list).getByRole("link", { name: /plan\.md/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete();

    await vi.waitFor(() => {
      expect(host.delete).toHaveBeenCalledWith({
        taskId: TASK_ID,
        paths: [PLAN_PATH],
      });
    });
    expect(listedPaths(queryClient)).toEqual([`${FOLDER}/task.md`]);
  });

  it("lists the initial prompt with no Delete in its row's menu", async () => {
    openPanel();
    const list = await screen.findByRole("list", { name: "Artifacts" });

    fireEvent.contextMenu(within(list).getByRole("link", { name: /task\.md/ }));

    expect(
      screen.queryByRole("menuitem", { name: "Delete" }),
    ).not.toBeInTheDocument();
  });

  it("offers no Delete in a picked up task, whose folder holds read-only copies", async () => {
    openPanel(search({ doc: PLAN_PATH }), {
      ...TASK,
      pickedUp: { memberName: "Grace", memberTaskState: "on" },
    });
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    expect(
      screen.queryByRole("button", { name: "More actions" }),
    ).not.toBeInTheDocument();
  });

  it("gives the document back in the list when the host refuses, and says so", async () => {
    host.delete.mockRejectedValue(
      new ORPCError("DOCUMENT.NOT_DELETABLE", { message: "refused" }),
    );
    const queryClient = openPanel();
    const list = await screen.findByRole("list", { name: "Artifacts" });

    fireEvent.contextMenu(within(list).getByRole("link", { name: /plan\.md/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete();

    expect(
      await screen.findByText("plan.md can't be deleted"),
    ).toBeInTheDocument();
    expect(listedPaths(queryClient)).toEqual([PLAN_PATH, `${FOLDER}/task.md`]);
  });

  it("keeps the tab open on the document when its folder is read-only, and names the file and the reason", async () => {
    host.delete.mockRejectedValue(
      new ORPCError("DOCUMENT.TASK_FOLDER_READ_ONLY", { message: "read-only" }),
    );
    const queryClient = openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete();

    expect(
      await screen.findByText("Couldn't delete plan.md"),
    ).toBeInTheDocument();
    expect(screen.getByText("The folder is read-only")).toBeInTheDocument();
    expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    expect(listedPaths(queryClient)).toEqual([PLAN_PATH, `${FOLDER}/task.md`]);
  });

  it("keeps the tab open when the failure is unexpected", async () => {
    host.delete.mockRejectedValue(new Error("EIO: i/o error"));
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete();

    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
  });

  it("closes the tab of each document deleted, when a second deletion starts before the first ends", async () => {
    DOCUMENTS = [document("notes.md", ago(5)), ...DOCUMENTS];
    host.documents.mockResolvedValue({
      variantDocuments: [],
      documents: DOCUMENTS,
    });
    const deletions = [
      Promise.withResolvers<null>(),
      Promise.withResolvers<null>(),
    ];
    for (const deletion of deletions) {
      host.delete.mockReturnValueOnce(deletion.promise);
    }
    openPanel(search({ tabs: [PLAN_PATH, NOTES_PATH], doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete();
    fireEvent.click(screen.getByRole("tab", { name: "notes.md" }));
    await screen.findByRole("heading", { level: 1, name: "Notes" });
    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete("notes.md");
    await vi.waitFor(() => {
      expect(host.delete).toHaveBeenCalledTimes(2);
    });
    for (const deletion of deletions) {
      deletion.resolve(null);
    }

    await vi.waitFor(() => {
      expect(locationSearch()).toEqual({});
    });
  });
});

async function pickCareful(): Promise<void> {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Version" }), {
    key: "Enter",
  });
  fireEvent.keyDown(await screen.findByRole("option", { name: /careful/u }), {
    key: "Enter",
  });
  await screen.findByRole("heading", { level: 1, name: "The careful plan" });
}

describe("the versions of a document", () => {
  const CAREFUL_PATH = `${FOLDER}/variants/careful/plan.md`;

  const VERSIONS = {
    worktree: { fingerprint: "b" },
    variants: [
      { label: "careful", kept: "not-kept", fingerprint: "a" },
      { label: "terse", kept: "kept", fingerprint: "b" },
    ],
  } as const;

  beforeEach(() => {
    Element.prototype.scrollIntoView = () => undefined;
    host.documents.mockResolvedValue(listOfVersions(VERSIONS));
    host.runs.mockResolvedValue({
      runs: [runOfVariants({ ...VERSIONS, taskId: TASK_ID })],
    });
    const before = FILES[CAREFUL_PATH];
    FILES[CAREFUL_PATH] = "# The careful plan\n";
    onTestFinished(() => {
      if (before === undefined) Reflect.deleteProperty(FILES, CAREFUL_PATH);
    });
  });

  it("change in the tab of the document, whose name stays", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    await pickCareful();

    expect(locationSearch()).toEqual({
      tabs: [CAREFUL_PATH],
      doc: CAREFUL_PATH,
    });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "plan.md",
    ]);
    expect(screen.getByRole("combobox", { name: "Version" })).toHaveTextContent(
      "Run 1 · careful",
    );
  });

  it("read the file of the tab again when its variant writes it, though another held the same content", async () => {
    const path = ".verdikt/runs/r1/try/terse/plan.md";
    const same = {
      worktree: null,
      variants: [
        { label: "careful", kept: null, fingerprint: "a" },
        { label: "terse", kept: null, fingerprint: "a" },
      ],
    } as const;
    const list = listOfVersions(same);
    host.documents.mockResolvedValue(list);
    host.runs.mockResolvedValue({
      runs: [runOfVariants({ ...same, taskId: TASK_ID })],
    });
    FILES[path] = "# Written once\n";
    onTestFinished(() => {
      Reflect.deleteProperty(FILES, path);
    });
    const queryClient = openPanel(search({ doc: path }));
    await screen.findByRole("heading", { level: 1, name: "Written once" });
    await vi.waitFor(() => {
      expect(cached(queryClient)).toEqual(list);
    });

    FILES[path] = "# Written twice\n";
    queryClient.setQueryData(documentListQuery(TASK_ID).queryKey, {
      ...list,
      variantDocuments: list.variantDocuments.map((listed) =>
        listed.path === path
          ? { ...listed, modifiedAt: ago(0), fingerprint: "b" }
          : listed,
      ),
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Written twice" }),
    ).toBeInTheDocument();
  });

  it("go one at a time: deleting the one shown erases its files alone, then shows the one left", async () => {
    openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    await pickCareful();
    host.documents.mockReturnValue(new Promise(() => undefined));

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(
      await screen.findByText(
        "Only the version Run 1 · careful is deleted. The other version stays. This can't be undone.",
      ),
    ).toBeInTheDocument();
    confirmDelete();

    await vi.waitFor(() => {
      expect(host.delete).toHaveBeenCalledExactlyOnceWith({
        taskId: TASK_ID,
        paths: [CAREFUL_PATH, ".verdikt/runs/r1/try/careful/plan.md"],
      });
      expect(locationSearch()).toEqual({ tabs: [PLAN_PATH], doc: PLAN_PATH });
    });
    expect(
      screen.queryByRole("combobox", { name: "Version" }),
    ).not.toBeInTheDocument();
  });

  it("come back when the host refuses to delete one", async () => {
    host.delete.mockRejectedValue(
      new ORPCError("DOCUMENT.NOT_DELETABLE", { message: "refused" }),
    );
    const queryClient = openPanel(search({ doc: PLAN_PATH }));
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    openMoreActions();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    confirmDelete();

    expect(
      await screen.findByText("plan.md can't be deleted"),
    ).toBeInTheDocument();
    expect(
      queryClient.getQueryData(documentListQuery(TASK_ID).queryKey),
    ).toEqual(listOfVersions(VERSIONS));
  });
});
