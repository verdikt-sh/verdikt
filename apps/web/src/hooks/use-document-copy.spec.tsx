import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type CopyChoice,
  type DocumentCopyTarget,
  useDocumentCopy,
} from "~/hooks/use-document-copy";
import {
  documentListQuery,
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";

type Incompatibility = {
  outdated: "app" | "server";
  version: string;
  neededVersion: string;
};

const host = vi.hoisted(() => ({
  mode: "organisation" as "organisation" | "solo",
  incompatibility: null as Incompatibility | null,
  worktree: "/Users/ada/Verdikt Worktrees/speed-up" as string | null,
  memberCopy: null as string | null,
  listed: [] as string[],
  documentPath: vi.fn<(input: { taskId: string; path: string }) => void>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { serverWith, SHOWING_NORTHWIND } =
    await import("~/__tests__/server-state");
  const client = {
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    server: {
      get: () =>
        Promise.resolve(
          serverWith(
            host.mode === "solo"
              ? null
              : {
                  organisation: { name: "Northwind" },
                  server: {
                    origin: "https://verdikt.northwind.dev",
                    host: "verdikt.northwind.dev",
                  },
                  account: {
                    email: "ada@northwind.dev",
                    role: "member",
                    name: null,
                  },
                  link: "reachable",
                  incompatibility: host.incompatibility,
                },
          ),
        ),
    },
    document: {
      list: () =>
        Promise.resolve({
          documents: host.listed.map((path) => ({ path })),
        }),
    },
    task: {
      list: () =>
        Promise.resolve({
          tasks: [
            {
              id: TASK_ID,
              worktree: {
                kind: "worktree",
                status: host.worktree === null ? "creating" : "ready",
                path: host.worktree,
                failure: null,
              },
            },
          ],
          flowConversations: [],
          toolConversations: [],
        }),
    },
    team: {
      documentPath: (input: { taskId: string; path: string }) => {
        host.documentPath(input);
        return Promise.resolve({ path: host.memberCopy });
      },
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

const TASK_ID = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";
const PLAN = ".verdikt/tasks/speed-up/plan v2.md";
const URL_OF_PLAN = `https://verdikt.northwind.dev/d/${TASK_ID}/.verdikt/tasks/speed-up/plan%20v2.md`;
const PATH_OF_PLAN = `/Users/ada/Verdikt Worktrees/speed-up/${PLAN}`;
const MEMBER_COPY = `/Users/ada/Library/Application Support/Verdikt/shared-documents/org/${TASK_ID}/plan.md`;

const writeText = vi.fn<(text: string) => Promise<void>>();
const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>();

const MINE: DocumentCopyTarget = {
  taskId: TASK_ID,
  path: PLAN,
  ofMember: false,
  shown: true,
  contents: null,
  lines: null,
};

const THEIRS: DocumentCopyTarget = { ...MINE, path: "plan.md", ofMember: true };

const LINK = ["link", "Copy link", null];
const PATH = ["path", "Copy path", null];
const CONTENTS = ["contents", "Copy contents", null];

class FakeClipboardItem {
  constructor(readonly parts: Record<string, Blob>) {}
}

async function copyOf(target: DocumentCopyTarget) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await Promise.all([
    queryClient.query(serverQuery()),
    queryClient.query(preferencesQuery()),
  ]);
  await queryClient.query(taskListQuery());
  await queryClient.query(documentListQuery(TASK_ID));
  return renderHook(() => useDocumentCopy(target), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  }).result;
}

function shapeOf(choices: readonly CopyChoice[]) {
  return choices.map(({ kind, label, disabledReason }) => [
    kind,
    label,
    disabledReason?.text ?? null,
  ]);
}

function choiceOf(
  choices: readonly CopyChoice[],
  kind: CopyChoice["kind"],
): CopyChoice {
  const choice = choices.find((candidate) => candidate.kind === kind);
  if (choice === undefined) throw new Error(`no ${kind} to copy`);
  return choice;
}

beforeEach(() => {
  host.mode = "organisation";
  host.incompatibility = null;
  host.worktree = "/Users/ada/Verdikt Worktrees/speed-up";
  host.memberCopy = MEMBER_COPY;
  host.listed = [PLAN];
  host.documentPath.mockReset();
  host.notify.mockReset();
  writeText.mockReset();
  writeText.mockResolvedValue();
  write.mockReset();
  write.mockResolvedValue();
  vi.stubGlobal("navigator", { clipboard: { writeText, write } });
  vi.stubGlobal("ClipboardItem", FakeClipboardItem);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useDocumentCopy, by the states of the copy button", () => {
  it("offers the path, then the link, of my shared document", async () => {
    const result = await copyOf(MINE);

    expect(shapeOf(result.current)).toEqual([PATH, LINK]);
  });

  it("offers the link alone while my task's worktree has no path yet", async () => {
    host.worktree = null;

    const result = await copyOf(MINE);

    expect(shapeOf(result.current)).toEqual([LINK]);
  });

  it("pauses the link with its reason and keeps the path while the versions differ", async () => {
    host.incompatibility = {
      outdated: "server",
      version: "0.3.0",
      neededVersion: "0.4.0",
    };

    const result = await copyOf(MINE);

    expect(shapeOf(result.current)).toEqual([
      PATH,
      [
        "link",
        "Copy link",
        "Paused: Northwind's server needs 0.4.0 or later. See the banner.",
      ],
    ]);
  });

  it("pauses the link alone while the versions differ and there is no path, and copies nothing from it", async () => {
    host.incompatibility = {
      outdated: "app",
      version: "0.3.0",
      neededVersion: "0.4.0",
    };
    host.worktree = null;

    const result = await copyOf(MINE);
    await choiceOf(result.current, "link").copy();

    expect(shapeOf(result.current)).toEqual([
      [
        "link",
        "Copy link",
        "Paused: update Verdikt to 0.4.0 or later. See the banner.",
      ],
    ]);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("offers the path alone in solo, and on a file of the worktree that is not in the task's documents", async () => {
    host.mode = "solo";
    const solo = await copyOf(MINE);
    host.mode = "organisation";
    host.listed = [];
    const plain = await copyOf(MINE);

    expect(shapeOf(solo.current)).toEqual([PATH]);
    expect(shapeOf(plain.current)).toEqual([PATH]);
  });

  it("offers nothing in solo while the worktree has no path", async () => {
    host.mode = "solo";
    host.worktree = null;

    const result = await copyOf(MINE);

    expect(result.current).toEqual([]);
  });

  it("offers no link for a path too long to open", async () => {
    const long = `${"a".repeat(2048)}.md`;
    host.listed = [long];

    const result = await copyOf({ ...MINE, path: long });

    expect(shapeOf(result.current)).toEqual([PATH]);
  });
});

describe("useDocumentCopy, on a colleague's document", () => {
  it("asks the host for the copy's path once the document is shown, and offers both", async () => {
    host.listed = [];

    const result = await copyOf(THEIRS);

    await waitFor(() => {
      expect(shapeOf(result.current)).toEqual([PATH, LINK]);
    });
    expect(host.documentPath).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: "plan.md",
    });
  });

  it("does not ask for the path of a document that is not shown", async () => {
    const result = await copyOf({ ...THEIRS, shown: false });

    expect(shapeOf(result.current)).toEqual([LINK]);
    expect(host.documentPath).not.toHaveBeenCalled();
  });

  it("offers the link alone when the host has no copy to give", async () => {
    host.memberCopy = null;

    const result = await copyOf(THEIRS);

    await waitFor(() => {
      expect(host.documentPath).toHaveBeenCalled();
    });
    expect(shapeOf(result.current)).toEqual([LINK]);
  });
});

describe("useDocumentCopy, copying", () => {
  it("copies the link without a word, and says what it copied when asked to", async () => {
    const result = await copyOf(MINE);
    const link = choiceOf(result.current, "link");

    expect(await link.copy()).toBe(true);
    expect(host.notify).not.toHaveBeenCalled();
    link.announce();

    expect(writeText).toHaveBeenCalledWith(URL_OF_PLAN);
    expect(host.notify).toHaveBeenCalledWith("DOC_LINK.COPIED", {
      link: URL_OF_PLAN,
    });
  });

  it("copies the raw path, spaces unquoted", async () => {
    const result = await copyOf(MINE);
    const path = choiceOf(result.current, "path");

    expect(await path.copy()).toBe(true);
    path.announce();

    expect(writeText).toHaveBeenCalledWith(PATH_OF_PLAN);
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("DOC_PATH.COPIED", {
      path: PATH_OF_PLAN,
    });
  });

  it("adds the selected lines to the path", async () => {
    const range = await copyOf({ ...MINE, lines: "12-30" });
    const line = await copyOf({ ...MINE, lines: "7" });

    await choiceOf(range.current, "path").copy();
    await choiceOf(line.current, "path").copy();

    expect(writeText.mock.calls).toEqual([
      [`${PATH_OF_PLAN}:12-30`],
      [`${PATH_OF_PLAN}:7`],
    ]);
  });

  it("copies the path of a colleague's copy", async () => {
    const result = await copyOf(THEIRS);
    await waitFor(() => {
      expect(shapeOf(result.current)).toEqual([PATH, LINK]);
    });

    await choiceOf(result.current, "path").copy();

    expect(writeText).toHaveBeenCalledWith(MEMBER_COPY);
  });

  it("says so, and only then, when the clipboard refuses the link or the path", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    const result = await copyOf(MINE);

    expect(await choiceOf(result.current, "link").copy()).toBe(false);
    expect(await choiceOf(result.current, "path").copy()).toBe(false);

    expect(host.notify.mock.calls).toEqual([
      ["DOC_LINK.NOT_COPIED"],
      ["DOC_PATH.NOT_COPIED"],
    ]);
  });
});

describe("useDocumentCopy, the contents", () => {
  it("offers the contents first when the reader gives them", async () => {
    const result = await copyOf({
      ...MINE,
      contents: { text: "x", html: null },
    });

    expect(shapeOf(result.current)).toEqual([CONTENTS, PATH, LINK]);
  });

  it("copies the text of a plain file as is", async () => {
    const result = await copyOf({
      ...MINE,
      contents: { text: "const a = 1;\n", html: null },
    });

    await choiceOf(result.current, "contents").copy();

    expect(writeText).toHaveBeenCalledWith("const a = 1;\n");
    expect(write).not.toHaveBeenCalled();
  });

  it("copies a file that has HTML as both its text and that HTML", async () => {
    const result = await copyOf({
      ...MINE,
      contents: { text: "# Plan\n", html: () => "<h1>Plan</h1>" },
    });

    expect(await choiceOf(result.current, "contents").copy()).toBe(true);

    const [[[item]]] = write.mock.calls as unknown as [[[FakeClipboardItem]]];
    expect(await item.parts["text/plain"]?.text()).toBe("# Plan\n");
    expect(await item.parts["text/html"]?.text()).toBe("<h1>Plan</h1>");
  });

  it("says so when the clipboard refuses the contents", async () => {
    write.mockRejectedValue(new Error("denied"));
    const result = await copyOf({
      ...MINE,
      contents: { text: "# Plan\n", html: () => "<h1>Plan</h1>" },
    });

    expect(await choiceOf(result.current, "contents").copy()).toBe(false);
    expect(host.notify).toHaveBeenCalledWith("DOC_CONTENTS.NOT_COPIED");
  });
});
