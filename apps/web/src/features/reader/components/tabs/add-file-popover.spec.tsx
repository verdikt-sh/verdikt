import type { Document } from "@repo/sdk";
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
import { ofOneVersion } from "~/__tests__/versioned-documents";
import { TooltipProvider } from "~/components/ui/tooltip";
import { AddFilePopover } from "~/features/reader/components/tabs/add-file-popover";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    document: {
      listFiles: () =>
        Promise.resolve({
          files: ["README.md", "src/api/router.ts"],
          truncated: false,
          next: 1,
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
  });
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const FOLDER = ".verdikt/tasks/fix-the-login";
const READ_AT = new Date("2026-11-15T10:00:00.000Z");

let router: { state: { location: { search: unknown } } };

function document(name: string): Document {
  return {
    name,
    path: `${FOLDER}/${name}`,
    kind: "markdown",
    title: name,
    excerpt: "",
    modifiedAt: READ_AT.toISOString(),
    initialPrompt: name === "task.md",
    fingerprint: null,
  };
}

function show() {
  const created = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <AddFilePopover
            taskId={TASK_ID}
            branch="alex/fix-the-login"
            worktreePath="/Users/someone/worktrees/fix-the-login"
            documents={ofOneVersion([document("plan.md"), document("task.md")])}
            failed={false}
            openTabs={[`${FOLDER}/plan.md`]}
            readAt={READ_AT}
            onCopyBranch={() => undefined}
            onWarm={() => undefined}
          />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  router = created;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={created} />
    </QueryClientProvider>,
  );
}

async function openPopover(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "Open a file" }));
  return screen.findByRole("dialog", { name: "Files of the task" });
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("opens the files of the task under the branch, with the focus in the search", async () => {
  show();

  const popover = await openPopover();

  expect(popover).toHaveTextContent("alex/fix-the-login");
  const search = within(popover).getByRole("combobox", {
    name: "Search files",
  });
  await vi.waitFor(() => {
    expect(search).toHaveFocus();
  });
  const list = within(popover).getByRole("list", { name: "Artifacts" });
  expect(within(list).getByRole("link", { name: /plan\.md/ })).toHaveAttribute(
    "data-open",
  );
});

it("closes once a file is opened, and shows that file", async () => {
  show();
  const popover = await openPopover();

  fireEvent.click(within(popover).getByRole("link", { name: /plan\.md/ }));

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Files of the task" }),
    ).not.toBeInTheDocument();
  });
  expect(router.state.location.search).toMatchObject({
    doc: `${FOLDER}/plan.md`,
  });
});

it("closes on Esc", async () => {
  show();
  const popover = await openPopover();

  fireEvent.keyDown(within(popover).getByRole("combobox"), {
    key: "Escape",
  });

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Files of the task" }),
    ).not.toBeInTheDocument();
  });
});
