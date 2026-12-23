import type { ScriptDiff } from "@repo/sdk";
import type { VariantCompareInput } from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { ChoiceVariant } from "~/api/variant.queries";
import { VariantSelect } from "~/features/reader/components/variant/variant-select";

const STEP = ".verdikt/runs/ship-1/pick";
const PLAN = `${STEP}/careful/plan.md`;
const VARIANT: Pick<
  ChoiceVariant,
  | "kind"
  | "agent"
  | "durationMs"
  | "score"
  | "why"
  | "flow"
  | "stepCount"
  | "setAside"
> = {
  kind: "skill",
  agent: "claude",
  flow: null,
  stepCount: null,
  durationMs: null,
  score: null,
  why: [],
  setAside: null,
};

const variants = vi.hoisted(() => {
  const listed: ChoiceVariant[] = [];
  return { listed };
});

const host = vi.hoisted(() => ({
  compare: vi.fn<(input: VariantCompareInput) => Promise<ScriptDiff | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ variant: { compare: host.compare } });
});

vi.mock("~/api/variant.queries", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useStepVariants: () => variants.listed,
}));

function show(compare: string | null = null) {
  const onSwap = vi.fn<(from: string, to: string) => void>();
  const onCompare = vi.fn<(slug: string | null) => void>();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VariantSelect
        taskId="0190a4c0-0000-7000-8000-000000000001"
        path={PLAN}
        compare={compare}
        onSwap={onSwap}
        onCompare={onCompare}
      />
    </QueryClientProvider>,
  );
  return { onSwap, onCompare };
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  host.compare.mockReset();
  host.compare.mockResolvedValue({ added: 7, removed: 5, lines: [] });
  variants.listed.splice(
    0,
    variants.listed.length,
    { ...VARIANT, label: "careful", rank: 1, dir: `${STEP}/careful` },
    { ...VARIANT, label: "terse", rank: 2, dir: `${STEP}/terse` },
  );
});

it("swaps the tab to the same file of the variant picked", async () => {
  const user = userEvent.setup();
  const { onSwap } = show();

  const trigger = screen.getByRole("combobox", { name: "Variant" });
  expect(trigger).toHaveTextContent("careful");
  trigger.focus();
  await user.keyboard("{Enter}");
  await user.click(await screen.findByRole("option", { name: "terse" }));

  expect(onSwap).toHaveBeenCalledExactlyOnceWith(PLAN, `${STEP}/terse/plan.md`);
});

it("compares the file with another variant, and stops comparing", async () => {
  const user = userEvent.setup();
  const { onCompare } = show();

  await user.click(screen.getByRole("button", { name: "Compare" }));
  expect(
    screen.queryByRole("menuitem", { name: "Stop comparing" }),
  ).not.toBeInTheDocument();
  await user.click(await screen.findByRole("menuitem", { name: /terse/ }));

  expect(onCompare).toHaveBeenCalledExactlyOnceWith("terse");
});

it("offers to stop comparing while a comparison shows", async () => {
  const user = userEvent.setup();
  const { onCompare } = show("terse");

  const button = screen.getByRole("button", { name: "Compare" });
  expect(button).toHaveAttribute("aria-pressed", "true");
  await user.click(button);
  await user.click(
    await screen.findByRole("menuitem", { name: "Stop comparing" }),
  );

  expect(onCompare).toHaveBeenCalledExactlyOnceWith(null);
});

it("offers no variant to pick when the step played only this one", () => {
  variants.listed.splice(1);
  show();

  expect(
    screen.queryByRole("combobox", { name: "Variant" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Compare" }),
  ).not.toBeInTheDocument();
});

it("says, for each other variant, how many lines of the file differ", async () => {
  const user = userEvent.setup();
  show();

  await user.click(screen.getByRole("button", { name: "Compare" }));

  expect(
    await screen.findByText("Compare plan.md of careful with"),
  ).toBeInTheDocument();
  const item = await screen.findByRole("menuitem", { name: /terse/ });
  await vi.waitFor(() => {
    expect(item).toHaveTextContent("12 lines · differs");
  });
  expect(host.compare).toHaveBeenCalledWith({
    taskId: "0190a4c0-0000-7000-8000-000000000001",
    left: PLAN,
    right: `${STEP}/terse/plan.md`,
  });
});
