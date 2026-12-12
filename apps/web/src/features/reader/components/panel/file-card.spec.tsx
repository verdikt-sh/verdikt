import type { OpenFileInput, OpenFileResult } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { FileCard } from "~/features/reader/components/panel/file-card";

const host = vi.hoisted(() => ({
  platform: "darwin",
  openFile: vi.fn<(input: OpenFileInput) => Promise<OpenFileResult>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: {
      list: () => Promise.resolve({ items: [], detected: true }),
      openFile: (input: OpenFileInput) => host.openFile(input),
    },
  };
  return {
    get hostPlatform() {
      return host.platform;
    },
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const PATH = ".verdikt/tasks/fix-the-login/export.zip";

function card(size: number | null = 2_516_582) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <FileCard
        taskId={TASK_ID}
        path={PATH}
        name="export.zip"
        size={size}
        ofMember={false}
      />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  host.platform = "darwin";
  host.openFile.mockReset();
});

it("names the file and its size", () => {
  card();

  expect(screen.getByText("export.zip")).toBeVisible();
  expect(screen.getByText("2.4 MB")).toBeVisible();
});

it("opens the file in the default app of the system", async () => {
  host.openFile.mockResolvedValue({ outcome: "opened", name: "", shown: "" });
  card();

  fireEvent.click(screen.getByRole("button", { name: "Open" }));

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: PATH,
      with: "default-app",
    });
  });
});

it("shows the file in Finder on macOS", async () => {
  host.openFile.mockResolvedValue({ outcome: "opened", name: "", shown: "" });
  card(null);

  fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: PATH,
      with: "file-manager",
    });
  });
});

it("shows the file in its folder on Linux", async () => {
  host.platform = "linux";
  host.openFile.mockResolvedValue({ outcome: "opened", name: "", shown: "" });
  card();

  fireEvent.click(screen.getByRole("button", { name: "Show in folder" }));

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith(
      expect.objectContaining({ with: "file-manager" }),
    );
  });
});
