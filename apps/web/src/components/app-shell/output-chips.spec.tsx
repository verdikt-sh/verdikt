import type { OutputRefreshed, RefreshOutputInput } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { OutputChips } from "~/components/app-shell/output-chips";
import type { OutputChipEntry } from "~/lib/output-chips";

const host = vi.hoisted(() => ({
  refreshOutput:
    vi.fn<(input: RefreshOutputInput) => Promise<OutputRefreshed>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    script: { refreshOutput: (input) => host.refreshOutput(input) },
  }),
);

const NOW = new Date("2026-12-18T10:00:30.000Z");

function entry(
  key: string,
  changes: Partial<OutputChipEntry["output"]> = {},
): OutputChipEntry {
  return {
    runId: "run",
    seq: 6,
    stepId: "open-pr",
    stepIndex: 5,
    output: {
      key,
      value: "https://github.com/acme/app/pull/482",
      type: "url",
      refresh: "./scripts/pr-status.sh",
      show: true,
      ...changes,
    },
  };
}

function showChips(entries: OutputChipEntry[], limit = 4) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OutputChips entries={entries} limit={limit} label="Outputs" />
    </QueryClientProvider>,
  );
  return screen.getByRole("list", { name: "Outputs" });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  host.refreshOutput.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("asks the refresh: script for the state and shows it with its checks and rows", async () => {
  host.refreshOutput.mockResolvedValue({
    answer: {
      kind: "state",
      state: {
        label: "#482",
        state: "Open",
        tone: "ok",
        checks: { passed: 12, running: 1, failed: 1 },
        rows: [{ label: "Review", value: "Approved", tone: "ok" }],
      },
      at: "2026-12-18T10:00:10.000Z",
    },
  });
  const chips = showChips([entry("pr_url")]);

  const chip = await within(chips).findByRole("link", {
    name: /^pr_url:\s?#482/u,
  });
  expect(host.refreshOutput).toHaveBeenCalledWith({
    runId: "run",
    seq: 6,
    key: "pr_url",
  });
  expect(chip).toHaveTextContent("Good: Open");
  expect(
    within(chip).getByRole("img", {
      name: "Checks: 12 passed, 1 running, 1 failed",
    }),
  ).toBeInTheDocument();

  chip.focus();
  await userEvent.setup().keyboard("{Enter}");
  const detail = await screen.findByRole("dialog");
  expect(detail).toHaveTextContent("ReviewGood: Approved");
  expect(detail).toHaveTextContent(
    "From step 6 · open-pr · refresh: ./scripts/pr-status.sh · now",
  );
  expect(
    within(detail).getByRole("link", { name: "Open link" }),
  ).toHaveAttribute("href", "https://github.com/acme/app/pull/482");
  expect(within(detail).getByRole("button", { name: "Copy" })).toBeVisible();
});

it("keeps the last state, greyed, and says why the refresh failed", async () => {
  host.refreshOutput.mockResolvedValue({
    answer: {
      kind: "failed",
      reason: "timed-out",
      last: {
        label: "#482",
        state: "Open",
        tone: "ok",
        checks: null,
        rows: [],
      },
      lastAt: "2026-12-18T09:59:00.000Z",
    },
  });
  const chips = showChips([entry("pr_url")]);

  const reason = await within(chips).findByRole("img", {
    name: "./scripts/pr-status.sh was stopped when it reached 10 seconds.",
  });
  const chip = within(chips).getByRole("link");
  expect(chip).toHaveTextContent("#482");
  expect(reason).toBeInTheDocument();

  await userEvent.setup().hover(chip);
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "./scripts/pr-status.sh was stopped when it reached 10 seconds.",
  );
});

it("makes an output link without refresh: a link that opens it, never asking for a state", () => {
  const chips = showChips([entry("pr_url", { refresh: null })]);

  expect(
    within(chips).getByRole("link", { name: /^pr_url:/u }),
  ).toHaveAttribute("href", "https://github.com/acme/app/pull/482");
  expect(host.refreshOutput).not.toHaveBeenCalled();
});

it("shows an output without refresh: as its value, never asking for a state", () => {
  const chips = showChips([
    entry("notes", { type: "summary", value: "Fixed it\nmore", refresh: null }),
  ]);

  expect(within(chips).getByRole("button")).toHaveTextContent(
    "notes: Fixed it",
  );
  expect(host.refreshOutput).not.toHaveBeenCalled();
});

it("shows six lines of a long JSON output, laid out, then all of it to scroll", async () => {
  const user = userEvent.setup();
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(96);
  const chips = showChips([
    entry("runs", {
      type: "text",
      value: '[{"a":1},{"a":2}]',
      refresh: null,
    }),
  ]);

  await user.click(
    within(chips).getByRole("button", { name: /runs · 2 items$/u }),
  );
  const detail = await screen.findByRole("dialog");
  const text = within(detail).getByText(/"a": 1/u);
  expect(text).toHaveClass("line-clamp-6");

  await user.click(within(detail).getByRole("button", { name: "Show more" }));
  expect(within(detail).getByRole("region", { name: "runs" })).toHaveClass(
    "overflow-y-auto",
  );
  expect(
    within(detail).getByRole("button", { name: "Show less" }),
  ).toBeVisible();
});

it("offers no Show more on an output that fits", async () => {
  const chips = showChips([
    entry("notes", { type: "text", value: "Ready", refresh: null }),
  ]);
  await userEvent.setup().click(within(chips).getByRole("button"));
  const detail = await screen.findByRole("dialog");
  expect(
    within(detail).queryByRole("button", { name: "Show more" }),
  ).not.toBeInTheDocument();
});

it("folds the outputs past the limit behind a +N button", async () => {
  host.refreshOutput.mockResolvedValue({ answer: null });
  const chips = showChips(
    [
      entry("a", { refresh: null }),
      entry("b", { refresh: null }),
      entry("c", { refresh: null }),
    ],
    2,
  );

  const more = within(chips).getByRole("button", { name: "1 more output" });
  await userEvent.setup().click(more);
  const rest = await screen.findByRole("list", { name: "More outputs" });
  expect(within(rest).getByRole("link")).toHaveTextContent("c:");
});

it("closes the detail of a chip clicked again, and gives the focus back to it on Escape", async () => {
  const user = userEvent.setup();
  const chips = showChips([
    entry("notes", { type: "text", value: "Ready", refresh: null }),
  ]);
  const chip = within(chips).getByRole("button", { name: /^notes:/u });

  chip.focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("dialog");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(chip).toHaveFocus());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(chip);
  await screen.findByRole("dialog");
  await user.click(chip);
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
});

it("leaves the focus where the user clicked outside a detail opened by keyboard", async () => {
  const user = userEvent.setup();
  const chips = showChips([
    entry("notes", { type: "text", value: "Ready", refresh: null }),
  ]);
  const chip = within(chips).getByRole("button", { name: /^notes:/u });

  chip.focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("dialog");
  await user.click(document.body);
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(chip).not.toHaveFocus();
});
