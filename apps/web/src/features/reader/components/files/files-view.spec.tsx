import type { Document, DocumentList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ofOneVersion, ofVersions } from "~/__tests__/versioned-documents";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FilesView } from "~/features/reader/components/files/files-view";
import type { VersionedDocument } from "~/lib/document-versions";

type FileList = { files: string[]; truncated: boolean; next: number };

const host = vi.hoisted(() => ({
  listFiles: vi.fn<(input: unknown) => Promise<FileList>>(),
  list: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  openFile: vi.fn<(input: unknown) => Promise<{ name: string }>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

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
    hostPlatform: "darwin",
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
    initialPrompt: name === "task.md",
    fingerprint: null,
  };
}

const DOCUMENTS = [
  document("notes.md", 5),
  document("plan.md", 31),
  document("task.md", 125),
];

function show(
  props: {
    openTabs?: readonly string[];
    onOpened?: () => void;
    documents?: readonly Document[];
    versioned?: readonly VersionedDocument[];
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
            documents={
              props.versioned ?? ofOneVersion(props.documents ?? DOCUMENTS)
            }
            failed={false}
            openTabs={props.openTabs ?? []}
            readAt={READ_AT}
            onWarm={() => undefined}
            {...(props.onOpened === undefined
              ? {}
              : { onOpened: props.onOpened })}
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
  host.list.mockResolvedValue({ variantDocuments: [], documents: DOCUMENTS });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("lists the documents, the most recently written first, counts them all, and says how many files of the worktree it searches", async () => {
  show();

  const list = await screen.findByRole("list", { name: "Artifacts" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["notes.md5m", "plan.md31m", "task.md2h"]);
  expect(screen.getByText("3", { exact: true })).toBeInTheDocument();
  expect(
    await screen.findByText(
      "Type to search the 7 files of the worktree by name.",
    ),
  ).toBeInTheDocument();
  expect(field()).toHaveAttribute("placeholder", "Search files by name");
  expect(field()).toHaveAttribute("aria-expanded", "false");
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

it("groups what a fuzzy name finds, artifacts first, the initial prompt kept out of the worktree files, with the characters found in bold", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);

  const results = await type("at");

  const options = within(results).getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual([
    "rate-limit.tssrc/api",
    "router.tssrc/api",
  ]);
  expect(within(results).queryByText("Artifacts")).not.toBeInTheDocument();
  expect(within(results).getByText("Worktree")).toBeInTheDocument();
  expect(within(results).getByText("2")).toBeInTheDocument();
  const first = options[0] ?? results;
  expect(within(first).getAllByText("at", { selector: "mark" })).toHaveLength(
    1,
  );
  expect(field()).toHaveAttribute("aria-expanded", "true");
  expect(options[0]).toHaveAttribute("aria-selected", "true");
  expect(field()).toHaveAttribute("aria-activedescendant", options[0]?.id);
  expect(host.listFiles).toHaveBeenCalledTimes(1);
});

it("searches the artifacts by name too, and says a non-text worktree file outside the task folder opens in the editor", async () => {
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

it("opens the first document, the most recently written, on Enter with no query", async () => {
  show();
  await screen.findByRole("list", { name: "Artifacts" });

  press("Enter");

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${FOLDER}/notes.md`,
    });
  });
});

it("sends a non-text worktree file outside the task folder to the editor on Enter, and leaves the tabs alone", async () => {
  show();
  await screen.findByText(/Type to search the 7 files/);
  await type("logo");

  press("Enter");

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: "src/ui/logo.png",
      with: null,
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

it("opens an image, a PDF and an other file of the task folder in the reader, each with the icon of its kind", async () => {
  show({
    documents: [
      { ...document("shot.png", 1), kind: "image" },
      { ...document("spec.pdf", 2), kind: "pdf" },
      { ...document("build.bin", 3), kind: "other-file" },
    ],
  });

  const list = await screen.findByRole("list", { name: "Artifacts" });

  const icons = ["shot.png", "spec.pdf", "build.bin"].map((name) => {
    const link = within(list).getByRole("link", { name: new RegExp(name) });
    expect(link).not.toHaveTextContent("Opens in");
    return link.innerHTML;
  });
  expect(icons).toEqual([
    expect.stringContaining("lucide-file-image"),
    expect.stringContaining("lucide-file-type"),
    expect.stringMatching(/lucide-file[\s"]/),
  ]);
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

it("shows no drop hint while files are dragged over the list: a file is added by writing it in the task folder", async () => {
  const { asFragment } = show();
  await screen.findByRole("list", { name: "Artifacts" });
  const shown = asFragment();

  fireEvent.dragEnter(droppedZone(), dragged(["Files"]));
  const leftToTheApp = fireEvent.dragOver(droppedZone(), dragged(["Files"]));

  expect(leftToTheApp).toBe(true);
  expect(asFragment()).toEqual(shown);
});

it("gives a document one row, with how many versions it has, in the list and in the search", async () => {
  const plan = ofVersions({
    worktree: { fingerprint: "b" },
    variants: [
      { label: "careful", kept: "not-kept", fingerprint: "a" },
      { label: "terse", kept: "kept", fingerprint: "b" },
    ],
  });
  host.listFiles.mockResolvedValue({
    files: plan.versions.flatMap(({ files }) => files),
    truncated: false,
    next: 1,
  });
  show({ versioned: [plan], openTabs: [plan.versions[1]?.path ?? ""] });

  const list = await screen.findByRole("list", { name: "Artifacts" });
  const link = within(list).getByRole("link");
  expect(link).toHaveTextContent(/^plan\.md2/u);
  expect(within(link).getByRole("img", { name: "2 versions" })).toBeVisible();
  expect(link).toHaveAttribute("data-open");

  const options = within(await type("plan")).getAllByRole("option");
  expect(options).toHaveLength(1);
  expect(options[0]).toHaveTextContent(/^plan\.md2/u);
});

it("counts the variants of a document while the choice waits", async () => {
  show({
    versioned: [
      ofVersions({
        worktree: null,
        variants: [
          { label: "careful", kept: null, fingerprint: "a" },
          { label: "terse", kept: null, fingerprint: "b" },
        ],
      }),
    ],
  });

  const list = await screen.findByRole("list", { name: "Artifacts" });
  expect(within(list).getByRole("link")).toHaveTextContent(/^plan\.md2/u);
});
