import type { ScriptDiff } from "@repo/sdk";
import type { VariantCompareInput } from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import type { ChoiceVariant } from "~/api/variant.queries";
import { VariantCompare } from "~/features/reader/components/variant/variant-compare";

const host = vi.hoisted(() => ({
  compare: vi.fn<(input: VariantCompareInput) => Promise<ScriptDiff | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ variant: { compare: host.compare } });
});

vi.mock("~/api/variant.queries", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useStepVariants: () => [
    { ...VARIANT, label: "careful", rank: 1, dir: `${STEP}/careful` },
    { ...VARIANT, label: "terse", rank: 2, dir: `${STEP}/terse` },
  ],
}));

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const STEP = ".verdikt/runs/ship-1/pick";
const VARIANT: Pick<ChoiceVariant, "kind" | "durationMs" | "score" | "why"> = {
  kind: "skill",
  durationMs: null,
  score: null,
  why: [],
};

function show() {
  const onStop = vi.fn<() => void>();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <VariantCompare
        taskId={TASK_ID}
        path={`${STEP}/careful/plan.md`}
        other="terse"
        onStop={onStop}
      />
    </QueryClientProvider>,
  );
  return { onStop };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  host.compare.mockReset();
});

it("shows the lines one variant's file adds and removes against the other's", async () => {
  host.compare.mockResolvedValue({
    added: 1,
    removed: 1,
    lines: [
      { change: "same", before: 1, after: 1, text: "# Plan" },
      { change: "removed", before: 2, after: null, text: "Write the tests." },
      { change: "added", before: null, after: 2, text: "Ship it." },
    ],
  });
  show();

  const compared = await screen.findByRole("region", {
    name: "Compare careful and terse",
  });
  expect(compared).toHaveTextContent("plan.mdcarefulvsterse");
  expect(compared).toHaveTextContent("2 lines · differs");
  expect(
    within(compared).getByRole("region", {
      name: "Changes to plan.md · careful",
    }),
  ).toHaveTextContent("Write the tests.");
  expect(
    within(compared).getByRole("region", {
      name: "Changes to plan.md · careful",
    }),
  ).not.toHaveTextContent("Ship it.");
  expect(
    within(compared).getByRole("region", {
      name: "Changes to plan.md · terse",
    }),
  ).toHaveTextContent("Ship it.");
  expect(host.compare).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    left: `${STEP}/careful/plan.md`,
    right: `${STEP}/terse/plan.md`,
  });
});

it("says the file cannot be shown when the other variant cannot be compared", async () => {
  host.compare.mockResolvedValue(null);
  show();

  expect(
    await screen.findByText("plan.md cannot be shown here"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Compare careful and terse" }),
  ).not.toBeInTheDocument();
});

it("says when the comparison could not be loaded", async () => {
  host.compare.mockRejectedValue(new Error("disk failed"));
  show();

  expect(
    await screen.findByText("Files could not be loaded."),
  ).toBeInTheDocument();
});

it("says the two files are the same, and stops comparing from its header", async () => {
  host.compare.mockResolvedValue({
    added: 0,
    removed: 0,
    lines: [{ change: "same", before: 1, after: 1, text: "# Plan" }],
  });
  const { onStop } = show();

  const compared = await screen.findByRole("region", {
    name: "Compare careful and terse",
  });
  expect(compared).toHaveTextContent("same lines");
  fireEvent.click(
    within(compared).getByRole("button", { name: "Stop comparing" }),
  );

  expect(onStop).toHaveBeenCalledOnce();
});
