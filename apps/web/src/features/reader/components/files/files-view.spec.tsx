import type { Document, DocumentList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FilesView } from "~/features/reader/components/files/files-view";

type FileList = { files: string[]; truncated: boolean; next: number };

const host = vi.hoisted(() => ({
  listFiles: vi.fn<(input: unknown) => Promise<FileList>>(),
  list: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  openFile: vi.fn<(input: unknown) => Promise<{ name: string }>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", () => ({ notify: host.notify }));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    document: {
      listFiles: (input: unknown) => host.listFiles(input),
      list: (input: unknown) => host.list(input),
      watchFiles: () => new Promise(() => undefined),
    },
    openIn: {
      list: () =>
        Promise.resolve({
          items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
          detected: true,
        }),
      openFile: (input: unknown) => host.openFile(input),
    },
  };
  return {
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const WORKTREE = "/Users/someone/worktrees/fix-the-login";
const FOLDER = ".verdikt/tasks/fix-the-login";
const READ_AT = new Date("2026-11-15T10:00:00.000Z");

const FILES = [
  "README.md",
  `${FOLDER}/notes.md`,
  `${FOLDER}/plan.md`,
  `${FOLDER}/task.md`,
  "src/api/rate-limit.ts",
  "src/api/router.ts",
  "src/ui/logo.png",
];

let router: { state: { location: { search: unknown } } };

function document(name: string, minutesAgo: number): Document {
  return {
    name,
    path: `${FOLDER}/${name}`,
    kind: "markdown",
    title: name,
    excerpt: "",
    modifiedAt: new Date(READ_AT.getTime() - minutesAgo * 60_000).toISOString(),
    addedAt: null,
    initialPrompt: name === "task.md",
  };
}

const DOCUMENTS = [
  document("task.md", 125),
  document("notes.md", 5),
  document("plan.md", 31),
];

function show(
  props: {
    openTabs?: readonly string[];
    onOpened?: () => void;
    documents?: readonly Document[];
    offers?: { add: (path: string) => void; dismiss: (path: string) => void };
    onDropFiles?: (files: readonly File[]) => void;
    keepsQuery?: boolean;
  } = {},
) {
  const created = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <FilesView
            taskId={TASK_ID}
            worktreePath={WORKTREE}
            documents={props.documents ?? DOCUMENTS}
            failed={false}
            openTabs={props.openTabs ?? []}
            readAt={READ_AT}
            onWarm={() => undefined}
            {...(props.onOpened === undefined
              ? {}
              : { onOpened: props.onOpened })}
            {...(props.offers === undefined ? {} : { offers: props.offers })}
            {...(props.onDropFiles === undefined
              ? {}
              : { onDropFiles: props.onDropFiles })}
            keepsQuery={props.keepsQuery === true}
          />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  router = created;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={created} />
    </QueryClientProvider>,
  );
}

function field(): HTMLElement {
  return screen.getByRole("combobox", { name: "Search files" });
}

async function type(query: string): Promise<HTMLElement> {
  fireEvent.change(await screen.findByRole("combobox"), {
    target: { value: query },
  });
  return screen.findByRole("listbox", { name: "Files" });
}

function press(key: string): void {
  fireEvent.keyDown(field(), { key });
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  host.listFiles.mockReset();
  host.listFiles.mockResolvedValue({ files: FILES, truncated: false, next: 1 });
  host.openFile.mockReset();
  host.openFile.mockResolvedValue({ name: "Zed" });
  host.notify.mockReset();
  host.list.mockReset();
  host.list.mockResolvedValue({ documents: DOCUMENTS, offers: [] });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("lists the artifacts newest first, leaves the initial prompt out of the list and its count, and says how many files of the worktree it searches", async () => {
  show();

  const list = await screen.findByRole("list", { name: "Artifacts" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["notes.md5m", "plan.md31m"]);
  expect(screen.getByText("2", { exact: true })).toBeInTheDocument();
  expect(
    await screen.findByText(
      "Type to search the 7 files of the worktree by name.",
    ),
  ).toBeInTheDocument();
  expect(field()).toHaveAttribute("placeholder", "Search files by name");
  expect(field()).toHaveAttribute("aria-expanded", "false");
});

it("lists an added file by its name and its folder, aged from when it was added, and finds it by its path", async () => {
  const added: Document = {
    ...document("docs/rate-limits.md", 3 * 24 * 60),
    path: "docs/rate-limits.md",
    addedAt: new Date(READ_AT.getTime() - 60_000).toISOString(),
  };
  show({ documents: [DOCUMENTS[0] ?? added, added, ...DOCUMENTS.slice(1)] });

  const list = await screen.findByRole("list", { name: "Artifacts" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["rate-limits.mddocs1m", "notes.md5m", "plan.md31m"]);
  expect(screen.getByText("3", { exact: true })).toBeInTheDocument();
  expect(within(list).getByTitle("docs/rate-limits.md")).toHaveTextContent(
    "docs",
  );

  const results = await type("docs/rate");

  expect(
    within(results)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["rate-limits.mddocs1m"]);
});

it("truncates a long name before its age, and shows the whole path on hover", async () => {
  show();

  const list = await screen.findByRole("list", { name: "Artifacts" });
  const name = within(list).getByText("notes.md");

  expect(name).toHaveClass("min-w-0", "truncate");
  expect(within(list).getByTitle(`${FOLDER}/notes.md`)).toContainElement(name);
});

it("says it searches only the first files when the host cut the list", async () => {
  host.listFiles.mockResolvedValue({
    files: Array.from({ length: 50_000 }, (_, index) => `f/${index}.ts`),
    truncated: true,
    next: 1,
  });
  show();

  expect(
    await screen.findByText(
      "Type to search the first 50,000 files of the worktree by name.",
    ),
  ).toBeInTheDocument();
});

it("groups what a fuzzy name finds, artifacts first, the initial prompt among the worktree files, with the characters found in bold", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);

  const results = await type("at");

  const options = within(results).getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual([
    "rate-limit.tssrc/api",
    "router.tssrc/api",
    "task.md.verdikt/tasks/fix-the-login",
  ]);
  expect(within(results).queryByText("Artifacts")).not.toBeInTheDocument();
  expect(within(results).getByText("Worktree")).toBeInTheDocument();
  expect(within(results).getByText("3")).toBeInTheDocument();
  const first = options[0] ?? results;
  expect(within(first).getAllByText("at", { selector: "mark" })).toHaveLength(
    1,
  );
  expect(field()).toHaveAttribute("aria-expanded", "true");
  expect(options[0]).toHaveAttribute("aria-selected", "true");
  expect(field()).toHaveAttribute("aria-activedescendant", options[0]?.id);
  expect(host.listFiles).toHaveBeenCalledTimes(1);
});

it("searches the artifacts by name too, and says a binary file opens in the editor", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);

  const results = await type("p");

  expect(within(results).getByText("Artifacts")).toBeInTheDocument();
  expect(
    within(results)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toContain("logo.pngsrc/uiOpens in Zed");
});

it("says how many more files match past the 60 it shows", async () => {
  host.listFiles.mockResolvedValue({
    files: Array.from({ length: 75 }, (_, index) => `src/part-${index}.ts`),
    truncated: false,
    next: 1,
  });
  show();
  await screen.findByText(/Type to search the 75 files/);

  const results = await type("part");

  expect(within(results).getAllByRole("option")).toHaveLength(60);
  expect(
    within(results).getByText("15 more. Keep typing to narrow them down."),
  ).toBeInTheDocument();
});

it("says when no file name matches", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);

  const results = await type("zzz");

  expect(results).toHaveTextContent('No file name matches "zzz".');
});

it("moves the selection with the arrows, round the ends, and opens it with Enter", async () => {
  const onOpened = vi.fn<() => void>();
  show({ onOpened });
  await screen.findByText(/Type to search the 7 files/);
  const results = await type("ra");

  press("ArrowUp");
  const options = within(results).getAllByRole("option");
  expect(options[2]).toHaveAttribute("aria-selected", "true");
  press("ArrowDown");
  press("ArrowDown");
  expect(options[1]).toHaveAttribute("aria-selected", "true");
  press("Enter");

  await vi.waitFor(() => {
    expect(router.state.location.search).toEqual({
      tabs: ["README.md"],
      doc: "README.md",
    });
  });
  expect(onOpened).toHaveBeenCalledTimes(1);
});

it("opens the newest artifact on Enter with no query", async () => {
  show();
  await screen.findByRole("list", { name: "Artifacts" });

  press("Enter");

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${FOLDER}/notes.md`,
    });
  });
});

it("sends a binary file to the editor on Enter, and leaves the tabs alone", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);
  await type("logo");

  press("Enter");

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: "src/ui/logo.png",
    });
  });
  expect(router.state.location.search).toEqual({});
});

it("empties the query on Esc and brings the artifacts back", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);
  await type("ra");

  press("Escape");

  expect(
    await screen.findByRole("list", { name: "Artifacts" }),
  ).toBeInTheDocument();
  expect(field()).toHaveValue("");
});

it("gives the query typed in the task's panel back when the list shows again, until Esc empties it", async () => {
  const { unmount } = show({ keepsQuery: true });
  await type("ra");
  unmount();

  const view = show({ keepsQuery: true });
  expect(await screen.findByRole("combobox")).toHaveValue("ra");
  press("Escape");
  view.unmount();

  show({ keepsQuery: true });
  expect(await screen.findByRole("combobox")).toHaveValue("");
});

it("keeps no query typed in a list that does not keep it, as in the + popover", async () => {
  const { unmount } = show();
  await type("ra");
  unmount();

  show({ keepsQuery: true });

  expect(await screen.findByRole("combobox")).toHaveValue("");
});

it("marks the files already open", async () => {
  show({ openTabs: [`${FOLDER}/plan.md`] });

  const list = await screen.findByRole("list", { name: "Artifacts" });

  expect(within(list).getByRole("link", { name: /plan\.md/ })).toHaveAttribute(
    "data-open",
  );
  expect(
    within(list).getByRole("link", { name: /notes\.md/ }),
  ).not.toHaveAttribute("data-open");
});

it("marks only the selected file while searching, not the files already open", async () => {
  show({ openTabs: ["src/api/router.ts"] });
  await screen.findByText(/Type to search the 7 files/);

  const results = await type("ra");

  const options = within(results).getAllByRole("option");
  expect(options.map((option) => option.dataset.selected)).toEqual([
    "true",
    "false",
    "false",
  ]);
  expect(options.some((option) => option.hasAttribute("data-open"))).toBe(
    false,
  );
});

it("says a worktree of one file holds one file", async () => {
  host.listFiles.mockResolvedValue({
    files: ["README.md"],
    truncated: false,
    next: 1,
  });
  show();

  expect(
    await screen.findByText(
      "Type to search the 1 file of the worktree by name.",
    ),
  ).toBeInTheDocument();
});

it("asks the host for the files again when the search gets the focus", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);
  expect(host.listFiles).toHaveBeenCalledTimes(1);

  fireEvent.focus(field());

  await vi.waitFor(() => {
    expect(host.listFiles).toHaveBeenCalledTimes(2);
  });
});

it("shows the files the host lists when the search gets the focus", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);
  host.listFiles.mockResolvedValue({
    files: [...FILES, "src/big.ts"],
    truncated: false,
    next: 2,
  });

  fireEvent.focus(field());

  expect(
    await screen.findByText(/Type to search the 8 files/),
  ).toBeInTheDocument();
  const results = await type("big.ts");
  expect(
    within(results)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual([expect.stringContaining("big.ts")]);
});

function dragged(types: string[], files: File[] = []) {
  return { dataTransfer: { types, files, dropEffect: "none" } };
}

function droppedZone(): HTMLElement {
  return screen.getByRole("list", { name: "Artifacts" });
}

it("shows what a session wrote outside the task folder under the artifacts, with its count, and hides it during a search", async () => {
  const add = vi.fn<(path: string) => void>();
  const dismiss = vi.fn<(path: string) => void>();
  host.list.mockResolvedValue({
    documents: DOCUMENTS,
    offers: [
      {
        path: "docs/rate-limits.md",
        modifiedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
      },
      {
        path: "NOTES.md",
        modifiedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
      },
    ],
  });
  show({ offers: { add, dismiss } });

  const offers = await screen.findByRole("list", {
    name: "Written outside the task folder",
  });
  expect(
    within(offers)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["rate-limits.mddocs2m", "NOTES.md3h"]);
  expect(
    screen.getByText("Written outside the task folder"),
  ).toBeInTheDocument();
  expect(screen.getAllByText("2", { exact: true })).toHaveLength(2);
  fireEvent.click(
    within(
      within(offers).getByRole("listitem", { name: "NOTES.md" }),
    ).getByRole("button", { name: "Add to artifacts" }),
  );
  fireEvent.click(
    within(
      within(offers).getByRole("listitem", { name: "docs/rate-limits.md" }),
    ).getByRole("button", { name: "Dismiss" }),
  );
  expect(add).toHaveBeenCalledWith("NOTES.md");
  expect(dismiss).toHaveBeenCalledWith("docs/rate-limits.md");

  await type("rate");

  expect(
    screen.queryByRole("list", { name: "Written outside the task folder" }),
  ).not.toBeInTheDocument();
});

it("shows no group when no session wrote outside the task folder", async () => {
  show({ offers: { add: vi.fn(), dismiss: vi.fn() } });

  await screen.findByRole("list", { name: "Artifacts" });
  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalled();
  });
  expect(
    screen.queryByText("Written outside the task folder"),
  ).not.toBeInTheDocument();
});

it("shows the drop hint while files are dragged over the list, until they leave it", async () => {
  show({ onDropFiles: vi.fn() });
  await screen.findByRole("list", { name: "Artifacts" });
  const zone = droppedZone();

  fireEvent.dragEnter(zone, dragged(["Files"]));

  expect(screen.getByText("Drop to add to artifacts")).toBeInTheDocument();
  expect(
    screen.getByText(
      "A .md or an .html. It stays where it is, and is listed here like the others.",
    ),
  ).toBeInTheDocument();

  const inside = createEvent.dragLeave(zone, dragged(["Files"]));
  Object.defineProperty(inside, "relatedTarget", { value: field() });
  fireEvent(zone, inside);
  expect(screen.getByText("Drop to add to artifacts")).toBeInTheDocument();

  const out = createEvent.dragLeave(zone, dragged(["Files"]));
  Object.defineProperty(out, "relatedTarget", { value: window.document.body });
  fireEvent(zone, out);
  expect(
    screen.queryByText("Drop to add to artifacts"),
  ).not.toBeInTheDocument();
});

it("shows nothing for a drag that carries no file, and hands the dropped files over", async () => {
  const onDropFiles = vi.fn<(files: readonly File[]) => void>();
  show({ onDropFiles });
  await screen.findByRole("list", { name: "Artifacts" });
  const zone = droppedZone();

  fireEvent.dragOver(zone, dragged(["text/plain"]));
  fireEvent.drop(zone, dragged(["text/plain"]));
  expect(
    screen.queryByText("Drop to add to artifacts"),
  ).not.toBeInTheDocument();
  expect(onDropFiles).not.toHaveBeenCalled();

  const notes = new File(["x"], "notes.md");
  fireEvent.dragOver(zone, dragged(["Files"], [notes]));
  fireEvent.drop(zone, dragged(["Files"], [notes]));

  expect(onDropFiles).toHaveBeenCalledWith([notes]);
  expect(
    screen.queryByText("Drop to add to artifacts"),
  ).not.toBeInTheDocument();
});

it("takes no drop when nothing is asked to receive one", async () => {
  show();
  await screen.findByRole("list", { name: "Artifacts" });

  fireEvent.dragEnter(droppedZone(), dragged(["Files"]));

  expect(
    screen.queryByText("Drop to add to artifacts"),
  ).not.toBeInTheDocument();
});
