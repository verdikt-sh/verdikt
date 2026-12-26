import type {
  PutBackInput,
  PutBackRead,
  PutBackSeen,
} from "@repo/sdk/checkpoint";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { PutBackBanner } from "~/components/app-shell/put-back-banner";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

const host = vi.hoisted(() => ({
  putBack: vi.fn<(input: PutBackInput) => Promise<PutBackRead>>(),
  putBackSeen: vi.fn<(input: PutBackInput) => Promise<PutBackSeen>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ checkpoint: host });
});

beforeEach(() => {
  vi.clearAllMocks();
  host.putBack.mockResolvedValue({ putBack: true });
});

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PutBackBanner taskId={TASK_ID} />
    </QueryClientProvider>,
  );
}

it("says the files were put back after Verdikt closed midway, until it is dismissed", async () => {
  host.putBackSeen.mockResolvedValue({ seen: true });
  show();

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Verdikt closed while it was changing the files of this worktree. It put them all back: nothing started, and nothing was lost.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  await vi.waitFor(() => {
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  expect(host.putBackSeen).toHaveBeenCalledExactlyOnceWith({ taskId: TASK_ID });
});

it("says nothing when no change was cut short", async () => {
  host.putBack.mockResolvedValue({ putBack: false });
  show();

  await vi.waitFor(() => {
    expect(host.putBack).toHaveBeenCalled();
  });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
