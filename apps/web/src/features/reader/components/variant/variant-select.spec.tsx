import type { VariantStepInput, VariantStepRead } from "@repo/sdk/variant";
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
  | "ruledOut"
> = {
  kind: "skill",
  agent: "claude",
  flow: null,
  stepCount: null,
  durationMs: null,
  score: null,
  why: [],
  ruledOut: null,
};

const variants = vi.hoisted(() => {
  const listed: ChoiceVariant[] = [];
  return { listed };
});

const host = vi.hoisted(() => ({
  step: vi.fn<(input: VariantStepInput) => Promise<VariantStepRead>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ variant: { step: host.step } });
});

vi.mock("~/api/variant.queries", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useStepVariants: () => variants.listed,
}));

function stepOf(written: Record<string, string[]>): VariantStepRead {
  return {
    fromStart: true,
    variants: Object.entries(written).map(([slug, paths]) => ({
      slug,
      added: 0,
      removed: 0,
      files: [],
      artifacts: paths.map((path) => ({
        name: path.slice(path.lastIndexOf("/") + 1),
        path,
        bytes: 12,
        at: "2026-12-20T08:00:00.000Z",
      })),
    })),
    documents: [],
  };
}

function show() {
  const onSwap = vi.fn<(from: string, to: string) => void>();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VariantSelect
        taskId="0190a4c0-0000-7000-8000-000000000001"
        path={PLAN}
        onSwap={onSwap}
      />
    </QueryClientProvider>,
  );
  return { onSwap };
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  host.step.mockReset();
  host.step.mockResolvedValue(
    stepOf({ careful: [PLAN], terse: [`${STEP}/terse/plan.md`] }),
  );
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

  const trigger = await screen.findByRole("combobox", { name: "Variant" });
  expect(trigger).toHaveTextContent("careful");
  trigger.focus();
  await user.keyboard("{Enter}");
  await user.click(await screen.findByRole("option", { name: "terse" }));

  expect(onSwap).toHaveBeenCalledExactlyOnceWith(PLAN, `${STEP}/terse/plan.md`);
});

it("swaps to a document of the same name kept in another folder", async () => {
  const user = userEvent.setup();
  host.step.mockResolvedValue(
    stepOf({
      careful: [PLAN],
      terse: [`${STEP}/terse/documents/plan.md`],
    }),
  );
  const { onSwap } = show();

  (await screen.findByRole("combobox", { name: "Variant" })).focus();
  await user.keyboard("{Enter}");
  await user.click(await screen.findByRole("option", { name: "terse" }));

  expect(onSwap).toHaveBeenCalledExactlyOnceWith(
    PLAN,
    `${STEP}/terse/documents/plan.md`,
  );
});

it("offers only the variants that wrote this document", async () => {
  const user = userEvent.setup();
  variants.listed.push({
    ...VARIANT,
    label: "broken",
    rank: 3,
    dir: `${STEP}/broken`,
  });
  show();

  (await screen.findByRole("combobox", { name: "Variant" })).focus();
  await user.keyboard("{Enter}");

  await screen.findByRole("option", { name: "terse" });
  expect(
    screen.getAllByRole("option").map((option) => option.textContent),
  ).toEqual(["careful", "terse"]);
});

it("offers no variant to pick when no other wrote this document", async () => {
  host.step.mockResolvedValue(
    stepOf({ careful: [PLAN], terse: [`${STEP}/terse/other.md`] }),
  );
  show();

  await vi.waitFor(() => {
    expect(host.step).toHaveBeenCalled();
  });
  expect(
    screen.queryByRole("combobox", { name: "Variant" }),
  ).not.toBeInTheDocument();
});
