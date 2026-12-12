import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { TabOpenedProvider } from "~/components/app-shell/tab-link";
import {
  type FileToOpen,
  useOpenFile,
} from "~/features/reader/hooks/use-open-file";

type OpenInput = { taskId: string; path: string };

type OpenResult = {
  outcome: "opened" | "not-found";
  name: string | null;
  shown: string | null;
};

const ZED = { id: "zed", kind: "editor", name: "Zed", hidden: false } as const;

const OPENED_IN_ZED: OpenResult = {
  outcome: "opened",
  name: "Zed",
  shown: "~/Verdikt/fix-login/src/ui/logo.png",
};

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  openFile: vi.fn<(input: OpenInput) => Promise<OpenResult>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: {
      list: () => host.list(),
      openFile: (input: OpenInput) => host.openFile(input),
    },
  };
  return {
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

let open: (file: FileToOpen) => void = () => undefined;

let unmount: () => void = () => undefined;

function Opener() {
  open = useOpenFile(TASK_ID);
  return <p>ready</p>;
}

async function mount(onOpened: () => void) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TabOpenedProvider onOpened={onOpened}>
          <Opener />
        </TabOpenedProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/?view=list"] }),
  });
  ({ unmount } = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  ));
  await screen.findByText("ready");
  return router;
}

beforeEach(() => {
  host.list.mockReset();
  host.list.mockResolvedValue({ items: [ZED], detected: true });
  host.openFile.mockReset();
  host.notify.mockReset();
});

it("opens a file it can read in a tab at once, with its lines, without asking the host", async () => {
  const onOpened = vi.fn<() => void>();
  const router = await mount(onOpened);

  open({ path: "src/api/router.ts", lines: "12-30" });

  await vi.waitFor(() => {
    expect(router.state.location.search).toEqual({
      view: "list",
      tabs: ["src/api/router.ts"],
      doc: "src/api/router.ts",
      lines: "12-30",
    });
  });
  expect(onOpened).toHaveBeenCalledTimes(1);
  expect(host.openFile).not.toHaveBeenCalled();
  expect(router.history.length).toBe(1);
});

it("sends a non-text worktree file outside the task folder to the default editor, without a toast", async () => {
  host.openFile.mockResolvedValue(OPENED_IN_ZED);
  const router = await mount(() => undefined);

  open({ path: "src/ui/logo.png" });

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalled();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.notify).not.toHaveBeenCalled();
  expect(host.openFile).toHaveBeenCalledWith({
    taskId: TASK_ID,
    path: "src/ui/logo.png",
    with: null,
  });
  expect(router.state.location.search).toEqual({ view: "list" });
});

it("follows the target it is given over the file's extension", async () => {
  host.openFile.mockResolvedValue(OPENED_IN_ZED);
  await mount(() => undefined);

  open({ path: "bin/tool", target: "editor" });

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: "bin/tool",
      with: null,
    });
  });
});

it("says the file is not in this task when the host finds no such file", async () => {
  host.openFile.mockResolvedValue({
    outcome: "not-found",
    name: null,
    shown: null,
  });
  await mount(() => undefined);

  open({ path: "src/ui/logo.png" });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.FILE_NOT_FOUND", {
      path: "src/ui/logo.png",
    });
  });
});

it.each([
  [new ORPCError("OPEN_IN.APP_MISSING"), "OPEN_IN.APP_MISSING"],
  [new Error("gone"), "UNEXPECTED"],
])("says what went wrong when the editor did not open", async (error, code) => {
  host.openFile.mockRejectedValue(error);
  await mount(() => undefined);

  open({ path: "src/ui/logo.png" });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith(code, expect.anything());
  });
});

it("still says a file was not found once the row that asked is gone", async () => {
  const opened = Promise.withResolvers<OpenResult>();
  host.openFile.mockReturnValue(opened.promise);
  await mount(() => undefined);

  open({ path: "src/ui/logo.png" });
  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledOnce();
  });
  unmount();
  opened.resolve({ outcome: "not-found", name: null, shown: null });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("OPEN_IN.FILE_NOT_FOUND", {
      path: "src/ui/logo.png",
    });
  });
});
