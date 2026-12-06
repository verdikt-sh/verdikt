import { ORPCError } from "@orpc/client";
import type { Document, DocumentList, FileRead, Task } from "@repo/sdk";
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
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { Panel } from "~/features/reader/components/panel/panel";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import { documentListQuery, taskListQuery } from "~/lib/host-queries";
import { keepTabsInTheirTask } from "~/lib/panel-owner";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";
import { memoryOf } from "~/lib/task-panels";

type PathInput = { taskId: string; path: string };

type Fired = { id: string; index: number };

type Heard = (request: EngineRequest, answer: () => Promise<boolean>) => void;

const host = vi.hoisted(() => ({
  documents: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  add: vi.fn<(input: PathInput) => Promise<null>>(),
  removeAdded: vi.fn<(input: PathInput) => Promise<null>>(),
  delete: vi.fn<(input: PathInput) => Promise<null>>(),
  readFile: vi.fn<(input: PathInput) => Promise<FileRead>>(),
  shortcuts: new Set<(fired: Fired) => void>(),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    comment: { listUnread: () => new Promise(() => undefined) },
    team: { documentPath: () => Promise.resolve({ path: null }) },
    server: { get: () => Promise.resolve({ connection: null }) },
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
    },
    document: {
      list: (input: unknown) => host.documents(input),
      watchList: () => new Promise(() => undefined),
      readFile: (input: PathInput) => host.readFile(input),
      add: (input: PathInput) => host.add(input),
      removeAdded: (input: PathInput) => host.removeAdded(input),
      delete: (input: PathInput) => host.delete(input),
      listFiles: () =>
        Promise.resolve({
          files: ["README.md", "src/api/router.ts"],
          truncated: false,
          next: 1,
        }),
      watchFiles: () => new Promise(() => undefined),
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
      openFile: () => Promise.resolve({ name: "Zed" }),
    },
  };
  return {
    hostPlatform: "darwin",
    documentFrameUrl: "verdikt-document://frame/",
    onShortcut: (listener: (fired: Fired) => void) => {
      host.shortcuts.add(listener);
      return () => {
        host.shortcuts.delete(listener);
      };
    },
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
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
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: BRANCH,
  worktree: {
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
    addedAt: null,
    initialPrompt: name === "task.md",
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
  queryClient.setQueryData(taskListQuery().queryKey, { tasks: [task] });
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

function press(id: string): void {
  act(() => {
    for (const listener of host.shortcuts) listener({ id, index: 0 });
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
  DOCUMENTS = [document("task.md", ago(125)), document("plan.md", ago(31))];
  host.documents.mockReset();
  host.documents.mockResolvedValue({ documents: DOCUMENTS, offers: [] });
  host.add.mockReset();
  host.add.mockResolvedValue(null);
  host.removeAdded.mockReset();
  host.removeAdded.mockResolvedValue(null);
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
  it("lists the task's documents but the initial prompt with their age, under the branch it is on", async () => {
    openPanel();

    const list = await screen.findByRole("list", { name: "Artifacts" });
    const items = await within(list).findAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["plan.md31m"]);
    expect(screen.getByText("Artifacts")).toBeInTheDocument();
    expect(screen.getByText("1", { exact: true })).toBeInTheDocument();
    expect(row()).toHaveTextContent(`On${BRANCH}`);
    expect(
      within(row()).getByRole("button", { name: "Copy branch name" }),
    ).toBeInTheDocument();
    expect(host.documents).toHaveBeenCalledWith({ taskId: TASK_ID });
  });

  it("says where Claude writes documents when there are none yet", async () => {
    host.documents.mockResolvedValue({ documents: [], offers: [] });
    openPanel();

    expect(
      await screen.findByText(/No documents yet\. Claude writes them to/),
    ).toHaveTextContent(
      "No documents yet. Claude writes them to .verdikt/tasks/.",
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
      documents: [DOCUMENTS[0], document("plan.md", ago(0))].flatMap((listed) =>
        listed === undefined ? [] : [listed],
      ),
      offers: [],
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

function toastFor(text: string): HTMLElement {
  const item = screen
    .getAllByRole("listitem")
    .find(
      (listItem) =>
        listItem.hasAttribute("data-sonner-toast") &&
        listItem.textContent.includes(text),
    );
  if (item === undefined) throw new Error(`no toast for ${text}`);
  return item;
}

function addButton(): Promise<HTMLElement> {
  return screen.findByRole("button", { name: "Add to artifacts" });
}

function undo(): void {
  const toastItem = within(toastFor("stays where it is"));
  fireEvent.click(toastItem.getByRole("button", { name: "Undo" }));
}

function cached(queryClient: QueryClient): DocumentList {
  const key = documentListQuery(TASK_ID).queryKey;
  return queryClient.getQueryData(key) ?? { documents: [], offers: [] };
}

function listedPaths(queryClient: QueryClient): string[] {
  return cached(queryClient).documents.map((listed) => listed.path);
}

describe("adding a file of the worktree", () => {
  const ADDED_PATH = "docs/rate-limits.md";

  function addedDocument(): Document {
    return {
      ...document(ADDED_PATH, ago(0)),
      path: ADDED_PATH,
      title: "Rate limits",
      addedAt: ago(0),
    };
  }

  function hostKeepsWhatIsAdded(): void {
    let added = false;
    host.documents.mockImplementation(() =>
      Promise.resolve({
        documents: added
          ? [...DOCUMENTS.slice(0, 1), addedDocument(), ...DOCUMENTS.slice(1)]
          : DOCUMENTS,
        offers: [],
      }),
    );
    host.add.mockImplementation(() => {
      added = true;
      return Promise.resolve(null);
    });
    host.removeAdded.mockImplementation(() => {
      added = false;
      return Promise.resolve(null);
    });
  }

  async function openTheFile(): Promise<QueryClient> {
    const queryClient = openPanel(search({ doc: ADDED_PATH }));
    await screen.findByRole("heading", { level: 1, name: "Rate limits" });
    return queryClient;
  }

  async function addIt(): Promise<void> {
    fireEvent.click(await addButton());
    await screen.findByText(`${ADDED_PATH} stays where it is`);
  }

  it("adds a .md of the worktree from its header, lists it at once, and says so in a toast that undoes it", async () => {
    hostKeepsWhatIsAdded();
    const queryClient = await openTheFile();

    await addIt();

    expect(host.add).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: ADDED_PATH,
    });
    expect(listedPaths(queryClient)).toEqual([
      `${FOLDER}/task.md`,
      ADDED_PATH,
      PLAN_PATH,
    ]);
    expect(
      screen.queryByRole("button", { name: "Add to artifacts" }),
    ).not.toBeInTheDocument();

    undo();

    expect(await addButton()).toBeInTheDocument();
    expect(host.removeAdded).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: ADDED_PATH,
    });
    expect(listedPaths(queryClient)).not.toContain(ADDED_PATH);
  });

  it("gives back at once the offer an Undo restores, when the file was offered", async () => {
    const offer = { path: ADDED_PATH, modifiedAt: ago(5) };
    host.documents.mockResolvedValue({ documents: DOCUMENTS, offers: [offer] });
    const queryClient = await openTheFile();
    await vi.waitFor(() => {
      expect(cached(queryClient).offers).toEqual([offer]);
    });
    host.documents.mockReturnValue(new Promise(() => undefined));

    await addIt();
    expect(cached(queryClient).offers).toEqual([]);
    undo();

    await vi.waitFor(() => {
      expect(cached(queryClient).offers).toEqual([offer]);
    });
    expect(listedPaths(queryClient)).not.toContain(ADDED_PATH);
  });

  it("offers no add until the list is known; then none for a task document, nor for code", async () => {
    const list = Promise.withResolvers<DocumentList>();
    host.documents.mockReturnValue(list.promise);
    openPanel(
      search({ tabs: [PLAN_PATH, "src/api/router.ts"], doc: PLAN_PATH }),
    );
    await screen.findByRole("heading", { level: 1, name: "The plan" });

    expect(
      screen.queryByRole("button", { name: "Add to artifacts" }),
    ).not.toBeInTheDocument();

    list.resolve({ documents: DOCUMENTS, offers: [] });
    fireEvent.click(screen.getByRole("tab", { name: /router\.ts/ }));

    expect(
      await screen.findByRole("document", { name: "router.ts, source" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add to artifacts" }),
    ).not.toBeInTheDocument();
  });

  it("lists the file again when the host refuses its Undo", async () => {
    hostKeepsWhatIsAdded();
    host.removeAdded.mockRejectedValue(new Error("gone"));
    const queryClient = await openTheFile();
    await addIt();

    undo();

    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    expect(listedPaths(queryClient)).toContain(ADDED_PATH);
  });

  it("takes the file back out of the list when the host refuses it, and says why", async () => {
    host.add.mockRejectedValue(new ORPCError("DOCUMENT.NOT_IN_TASK"));
    const queryClient = await openTheFile();

    fireEvent.click(await addButton());

    expect(
      await screen.findByText("rate-limits.md is not in this task"),
    ).toBeInTheDocument();
    expect(listedPaths(queryClient)).not.toContain(ADDED_PATH);
    expect(await addButton()).toBeInTheDocument();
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
    ["a binary file", { kind: "other", content: null, fingerprint: null }],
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

  it("leaves the tab and the find bar alone on ⌘W and ⌘F while a terminal has focus", async () => {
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
    terminal.remove();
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
        path: PLAN_PATH,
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
    list.resolve({ documents: DOCUMENTS, offers: [] });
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
        path: PLAN_PATH,
      });
    });
    expect(listedPaths(queryClient)).toEqual([`${FOLDER}/task.md`]);
  });

  it("offers no Delete on the row of a document added from the worktree", async () => {
    const added: Document = {
      ...document("rate-limits.md", ago(3)),
      path: "docs/rate-limits.md",
      addedAt: ago(3),
    };
    host.documents.mockResolvedValue({
      documents: [...DOCUMENTS, added],
      offers: [],
    });
    openPanel();
    const list = await screen.findByRole("list", { name: "Artifacts" });

    fireEvent.contextMenu(
      await within(list).findByRole("link", { name: /rate-limits\.md/ }),
    );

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
    expect(listedPaths(queryClient)).toEqual([`${FOLDER}/task.md`, PLAN_PATH]);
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
    expect(listedPaths(queryClient)).toEqual([`${FOLDER}/task.md`, PLAN_PATH]);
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
    DOCUMENTS = [...DOCUMENTS, document("notes.md", ago(5))];
    host.documents.mockResolvedValue({ documents: DOCUMENTS, offers: [] });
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
