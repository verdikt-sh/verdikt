import type {
  ArchivedDocumentRead,
  ArchivedDocuments,
} from "@repo/sdk/archive";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ARCHIVED_TASK,
  ARCHIVED_TASK_ID,
  openArchivedPage,
} from "~/__tests__/archived-pages";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { ArchivedDocumentContainer } from "~/features/reader/archived-document.container";

const host = vi.hoisted(() => ({
  documents: vi.fn<(input: unknown) => Promise<ArchivedDocuments>>(),
  readDocument: vi.fn<(input: unknown) => Promise<ArchivedDocumentRead>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { CONNECTED_TO_NORTHWIND } = await import("~/__tests__/server-state");
  return fakeHost({
    automation: { runsOfTasks: () => Promise.resolve({ runs: [] }) },
    archive: {
      task: () => Promise.resolve({ ...ARCHIVED_TASK, orgId: NORTHWIND_ID }),
      documents: (input) => host.documents(input),
      readDocument: (input) => host.readDocument(input),
    },
    server: { get: () => Promise.resolve(CONNECTED_TO_NORTHWIND) },
  });
});

const PATH = ".verdikt/tasks/rename/notes.txt";

const LISTED = {
  path: PATH,
  kind: "other-file" as const,
  title: "notes.txt",
  excerpt: "",
  initialPrompt: false,
};

function openDocument(): void {
  openArchivedPage({
    at: "/archived/tasks/$archivedTaskId/documents/$",
    path: `/archived/tasks/${ARCHIVED_TASK_ID}/documents/${PATH}`,
    screen: <ArchivedDocumentContainer />,
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(900);
  }
  host.documents
    .mockReset()
    .mockResolvedValue({ place: "here", documents: [LISTED] });
  host.readDocument.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows the document where it was kept", async () => {
  host.readDocument.mockResolvedValue({
    kind: "read",
    file: {
      kind: "text",
      size: 9,
      content: "Two labels",
      fingerprint: "one",
      tooLarge: false,
    },
  });

  openDocument();

  expect(await screen.findByText("Two labels")).toBeVisible();
  expect(host.readDocument).toHaveBeenCalledWith({
    taskId: ARCHIVED_TASK_ID,
    path: PATH,
  });
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("notes.txt");
});

it("names the organisation it downloads from while the server answers", async () => {
  host.documents.mockResolvedValue({ place: "server", documents: [LISTED] });
  host.readDocument.mockReturnValue(new Promise(() => undefined));

  openDocument();

  expect(await screen.findByText("Downloading from Northwind")).toBeVisible();
});

it("says which organisation to connect to when its server does not answer", async () => {
  host.readDocument.mockResolvedValue({ kind: "unreachable", file: null });

  openDocument();

  expect(
    await screen.findByText("Connect to Northwind to open it"),
  ).toBeVisible();
});

it("says when the document is nowhere", async () => {
  host.readDocument.mockResolvedValue({ kind: "missing", file: null });

  openDocument();

  expect(
    await screen.findByText(/notes\.txt/, { selector: "p" }),
  ).toBeVisible();
});
