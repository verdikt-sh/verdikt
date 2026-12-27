import type { LeftConflictRead, MergePutBack } from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { FakeHostOverrides } from "~/__tests__/fake-host";
import { LeftConflictBanner } from "~/components/app-shell/left-conflict-banner";
import { leftConflictQuery, taskListQuery } from "~/lib/host-queries";
import { notifyFailure, notifyUntilDismissed } from "~/lib/notify";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

const host = vi.hoisted(() => ({
  leftConflict:
    vi.fn<(input: { taskId: string }) => Promise<LeftConflictRead>>(),
  putBackMerge: vi.fn<(input: { taskId: string }) => Promise<MergePutBack>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const overrides: FakeHostOverrides = {
    variant: {
      leftConflict: host.leftConflict,
      putBackMerge: host.putBackMerge,
    },
  };
  return fakeHost(overrides);
});

vi.mock("~/lib/notify", () => ({
  notifyFailure: vi.fn(),
  notifyUntilDismissed: vi.fn(),
}));

const LEFT = { files: ["prix.ts"], restorable: true };

beforeEach(() => {
  vi.clearAllMocks();
  host.leftConflict.mockResolvedValue(LEFT);
});

function show() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [{ id: TASK_ID, title: "Fix the prices" }],
    flowConversations: [],
    toolConversations: [],
  } as never);
  const view = render(
    <QueryClientProvider client={queryClient}>
      <LeftConflictBanner taskId={TASK_ID} edge="top" />
    </QueryClientProvider>,
  );
  return { queryClient, ...view };
}

function button(): Promise<HTMLElement> {
  return screen.findByRole("button", { name: "Put the files back" });
}

it("names the file that still has a conflict, says what the button keeps, in one line of fixed height", async () => {
  show();

  const banner = await screen.findByRole("status");
  expect(banner).toHaveTextContent("prix.ts still has a conflict");
  expect(banner).toHaveTextContent("keeps the current version in git");
  expect(banner).toHaveAttribute("data-fit", "line");
  expect(await button()).toBeEnabled();
});

it("names several files", async () => {
  host.leftConflict.mockResolvedValue({
    files: ["prix.ts", "total.ts"],
    restorable: true,
  });
  show();

  expect(await screen.findByRole("status")).toHaveTextContent(
    "prix.ts, total.ts still have a conflict",
  );
});

it("offers no button when the files cannot be put back", async () => {
  host.leftConflict.mockResolvedValue({ ...LEFT, restorable: false });
  show();

  const banner = await screen.findByRole("status");
  expect(banner).toHaveTextContent("prix.ts still has a conflict");
  expect(banner).not.toHaveTextContent("git");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("goes away by itself once the file was fixed by hand, and stops reading then", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { queryClient } = show();
    await screen.findByRole("status");
    host.leftConflict.mockResolvedValue(null);

    await act(() => vi.advanceTimersByTimeAsync(2100));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const reads = host.leftConflict.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(host.leftConflict).toHaveBeenCalledTimes(reads);
    expect(
      queryClient.getQueryData(leftConflictQuery(TASK_ID).queryKey),
    ).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("asks once on a double click, stays busy until the message is read again, then says which commit keeps the version replaced", async () => {
  const answer = Promise.withResolvers<MergePutBack>();
  host.putBackMerge.mockReturnValue(answer.promise);
  show();
  const put = await button();

  fireEvent.click(put);
  await vi.waitFor(() => {
    expect(put).toBeDisabled();
  });
  fireEvent.click(put);
  host.leftConflict.mockResolvedValue(null);
  await act(async () => {
    answer.resolve({
      outcome: "put-back",
      kept: { paths: ["prix.ts"], commit: "0123456789abcdef" },
    });
    await answer.promise;
  });

  await vi.waitFor(() => {
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  expect(host.putBackMerge).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
  });
  await vi.waitFor(() => {
    expect(notifyUntilDismissed).toHaveBeenCalledExactlyOnceWith(
      "FLOW_STEP.CONFLICT_PUT_BACK",
      {
        about: TASK_ID,
        values: {
          title: "Fix the prices",
          files: "prix.ts",
          commit: expect.stringMatching(/^0123456/u),
        },
      },
    );
  });
});

it("still says which commit keeps the version replaced when the page was left meanwhile", async () => {
  const answer = Promise.withResolvers<MergePutBack>();
  host.putBackMerge.mockReturnValue(answer.promise);
  const { unmount } = show();
  fireEvent.click(await button());
  await vi.waitFor(() => {
    expect(host.putBackMerge).toHaveBeenCalledTimes(1);
  });
  unmount();

  answer.resolve({
    outcome: "put-back",
    kept: { paths: ["prix.ts"], commit: "0123456789abcdef" },
  });

  await vi.waitFor(() => {
    expect(notifyUntilDismissed).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ["failed", "FLOW_STEP.CONFLICT_NOT_PUT_BACK"],
  ["playing", "FLOW_STEP.CONFLICT_STILL_PLAYING"],
] as const)(
  "says the files are not put back when the host answers %s, and keeps the button",
  async (outcome, code) => {
    host.putBackMerge.mockResolvedValue({ outcome, kept: null });
    show();
    fireEvent.click(await button());

    await vi.waitFor(() => {
      expect(notifyFailure).toHaveBeenCalledExactlyOnceWith(null, code);
    });
    expect(await button()).toBeEnabled();
  },
);
