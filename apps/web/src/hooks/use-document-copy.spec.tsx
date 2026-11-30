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
  const client = {
    server: {
      get: () =>
        Promise.resolve({
          connection:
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
        }),
    },
    document: {
      list: () =>
        Promise.resolve({
          documents: host.listed.map((path) => ({ path })),
          offers: [],
        }),
    },
    task: {
      list: () =>
        Promise.resolve({
          tasks: [
            {
              id: TASK_ID,
              worktree: {
                status: host.worktree === null ? "creating" : "ready",
                path: host.worktree,
                failure: null,
              },
            },
          ],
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

vi.mock("~/lib/notify", () => ({ notify: host.notify }));

const TASK_ID = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";
const PLAN = ".verdikt/tasks/speed-up/plan v2.md";
const URL_OF_PLAN = `https://verdikt.northwind.dev/d/${TASK_ID}/.verdikt/tasks/speed-up/plan%20v2.md`;
const PATH_OF_PLAN = `/Users/ada/Verdikt Worktrees/speed-up/${PLAN}`;
const MEMBER_COPY = `/Users/ada/Library/Application Support/Verdikt/shared-documents/org/${TASK_ID}/plan.md`;

const writeText = vi.fn<(text: string) => Promise<void>>();

const MINE: DocumentCopyTarget = {
  taskId: TASK_ID,
  path: PLAN,
  ofMember: false,
  shown: true,
};

const THEIRS: DocumentCopyTarget = { ...MINE, path: "plan.md", ofMember: true };

const LINK = ["link", "Copy link", null];
const PATH = ["path", "Copy path", null];

async function copyOf(target: DocumentCopyTarget) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await queryClient.query(serverQuery());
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
  vi.stubGlobal("navigator", { clipboard: { writeText } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useDocumentCopy, by the states of the copy button", () => {
  it("offers the link, then the path, of my shared document", async () => {
    const result = await copyOf(MINE);

    expect(shapeOf(result.current)).toEqual([LINK, PATH]);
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
      [
        "link",
        "Copy link",
        "Paused: Northwind's server needs 0.4.0 or later. See the banner.",
      ],
      PATH,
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
      expect(shapeOf(result.current)).toEqual([LINK, PATH]);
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
  it("copies the link and shows exactly what it copied", async () => {
    const result = await copyOf(MINE);

    await choiceOf(result.current, "link").copy();

    expect(writeText).toHaveBeenCalledWith(URL_OF_PLAN);
    expect(host.notify).toHaveBeenCalledWith("DOC_LINK.COPIED", {
      link: URL_OF_PLAN,
    });
  });

  it("copies the raw path, spaces unquoted, and shows it", async () => {
    const result = await copyOf(MINE);

    await choiceOf(result.current, "path").copy();

    expect(writeText).toHaveBeenCalledWith(PATH_OF_PLAN);
    expect(host.notify).toHaveBeenCalledWith("DOC_PATH.COPIED", {
      path: PATH_OF_PLAN,
    });
  });

  it("copies the path of a colleague's copy", async () => {
    const result = await copyOf(THEIRS);
    await waitFor(() => {
      expect(shapeOf(result.current)).toEqual([LINK, PATH]);
    });

    await choiceOf(result.current, "path").copy();

    expect(writeText).toHaveBeenCalledWith(MEMBER_COPY);
  });

  it("says so when the clipboard refuses the link or the path", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    const result = await copyOf(MINE);

    await choiceOf(result.current, "link").copy();
    await choiceOf(result.current, "path").copy();

    expect(host.notify).toHaveBeenCalledWith("DOC_LINK.NOT_COPIED");
    expect(host.notify).toHaveBeenCalledWith("DOC_PATH.NOT_COPIED");
  });
});
