import type { ScriptDiff } from "@repo/sdk";
import type {
  VariantChanges,
  VariantFileDiffInput,
  VariantStepInput,
  VariantStepRead,
} from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import type { ChoiceVariant } from "~/api/variant.queries";
import { TooltipProvider } from "~/components/ui/tooltip";
import { VariantChangesReader } from "~/features/reader/components/variant/variant-changes-reader";

const host = vi.hoisted(() => ({
  step: vi.fn<(input: VariantStepInput) => Promise<VariantStepRead>>(),
  fileDiff:
    vi.fn<(input: VariantFileDiffInput) => Promise<ScriptDiff | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    variant: { step: host.step, fileDiff: host.fileDiff },
  });
});

vi.mock("~/api/variant.queries", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useStepVariants: () => [
    { ...VARIANT, label: "careful", rank: 1, dir: `${STEP}/careful` },
    { ...VARIANT, label: "terse", rank: 2, dir: `${STEP}/terse` },
    { ...VARIANT, label: "broken", rank: 3, dir: `${STEP}/broken` },
  ],
}));

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const STEP = ".verdikt/runs/ship-1/pick";
const CAREFUL = `${STEP}/careful/`;
const VARIANT: Pick<ChoiceVariant, "kind" | "durationMs" | "score" | "why"> = {
  kind: "skill",
  durationMs: null,
  score: null,
  why: [],
};

const CHANGES: VariantChanges = {
  slug: "careful",
  added: 12,
  removed: 3,
  files: [
    { path: "src/login.ts", change: "M", added: 12, removed: 3 },
    { path: "docs/logo.png", change: "A", added: null, removed: null },
  ],
  artifacts: [
    {
      name: "plan.md",
      path: `${CAREFUL}plan.md`,
      bytes: 2048,
      at: "2026-12-20T08:00:00.000Z",
    },
  ],
};

const DIFF: ScriptDiff = {
  added: 1,
  removed: 1,
  lines: [
    { change: "same", before: 1, after: 1, text: "export function login() {" },
    { change: "removed", before: 2, after: null, text: "  return false;" },
    { change: "added", before: null, after: 2, text: "  return check();" },
  ],
};

function stepOf(...variants: VariantChanges[]): VariantStepRead {
  return {
    fromStart: true,
    variants: [...variants, { ...CHANGES, slug: "terse" }],
    documents: [],
  };
}

function show(path = CAREFUL) {
  const onSwap = vi.fn<(from: string, to: string) => void>();
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <VariantChangesReader taskId={TASK_ID} path={path} onSwap={onSwap} />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { onSwap, router };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
  host.step.mockResolvedValue(stepOf(CHANGES));
  host.fileDiff.mockResolvedValue(DIFF);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  host.step.mockReset();
  host.fileDiff.mockReset();
});

it("shows the ranked variants of the step, the artifacts and the changed files, with the first file's diff", async () => {
  show();

  const chips = await screen.findByRole("group", { name: "Variants" });
  expect(
    within(chips).getByRole("button", { name: "#1 careful" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    within(chips).getByRole("button", { name: "#2 terse" }),
  ).toHaveAttribute("aria-pressed", "false");
  expect(
    screen.queryByText("refs/verdikt/", { exact: false }),
  ).not.toBeInTheDocument();
  const artifacts = screen.getByRole("region", { name: "Artifacts" });
  expect(artifacts).toHaveTextContent("plan.md");
  const files = screen.getByRole("region", { name: "Changed files" });
  expect(
    within(files).getByRole("button", { name: /src\/login\.ts/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    within(files).getByRole("button", { name: /docs\/logo\.png/ }),
  ).toHaveTextContent("binary");
  expect(
    await screen.findByRole("region", { name: "Changes to src/login.ts" }),
  ).toHaveTextContent("return check();");
  expect(host.step).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    step: STEP,
  });
  expect(host.fileDiff).toHaveBeenCalledWith({
    taskId: TASK_ID,
    dir: CAREFUL,
    path: "src/login.ts",
  });
});

it("offers no chip for a variant that produced nothing, and says so when it is asked", async () => {
  show(`${STEP}/broken/`);

  expect(
    await screen.findByText("broken has nothing left to show"),
  ).toBeInTheDocument();
  const chips = screen.getByRole("group", { name: "Variants" });
  expect(
    within(chips)
      .getAllByRole("button")
      .map((chip) => chip.textContent),
  ).toEqual(["#1 careful", "#2 terse"]);
});

it("shows no empty row in place of the chips once the step has no variant left to compare", async () => {
  show(".verdikt/runs/ship-1/earlier/careful/");

  await screen.findByRole("region", { name: "Changed files" });
  expect(
    screen.queryByRole("group", { name: "Variants" }),
  ).not.toBeInTheDocument();
});

it("swaps the tab to the same place of another variant from its chip", async () => {
  const { onSwap } = show();

  fireEvent.click(await screen.findByRole("button", { name: "#2 terse" }));

  expect(onSwap).toHaveBeenCalledExactlyOnceWith(CAREFUL, `${STEP}/terse/`);
});

it("opens an artifact of the variant in its own tab", async () => {
  const { router } = show();

  const artifacts = await screen.findByRole("region", { name: "Artifacts" });
  fireEvent.click(within(artifacts).getByRole("button", { name: /plan\.md/ }));

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      tabs: [`${CAREFUL}plan.md`],
    });
  });
});

it("says a binary file has no line to show", async () => {
  show();

  const files = await screen.findByRole("region", { name: "Changed files" });
  fireEvent.click(
    within(files).getByRole("button", { name: /docs\/logo\.png/ }),
  );

  expect(
    await screen.findByText("docs/logo.png is a binary file: no line to show."),
  ).toBeInTheDocument();
});

it("shows no artifact section for a variant that wrote none", async () => {
  host.step.mockResolvedValue(stepOf({ ...CHANGES, artifacts: [] }));
  show();

  await screen.findByRole("region", { name: "Changed files" });
  expect(
    screen.queryByRole("region", { name: "Artifacts" }),
  ).not.toBeInTheDocument();
});

it("says a variant whose changes are gone has nothing left to show", async () => {
  host.step.mockResolvedValue(null);
  show();

  expect(
    await screen.findByText("careful has nothing left to show"),
  ).toBeInTheDocument();
});

it("says when the changes of a variant could not be read", async () => {
  host.step.mockRejectedValue(new Error("git failed"));
  show();

  expect(
    await screen.findByText("The changes of careful could not be read."),
  ).toBeInTheDocument();
});

it("counts the artifacts and the changed files since the start, and says which file of how many the diff shows", async () => {
  show();

  const artifacts = await screen.findByRole("region", { name: "Artifacts" });
  expect(artifacts).toHaveTextContent("Artifacts 1");
  expect(artifacts).toHaveTextContent("of careful, open as documents");
  const files = screen.getByRole("region", { name: "Changed files" });
  expect(files).toHaveTextContent("Changed files 2");
  expect(files).toHaveTextContent("since the start · +12 −3");
  const shown = screen.getByRole("group", { name: "Shown file" });
  expect(shown).toHaveTextContent("src/login.ts");
  expect(shown).toHaveTextContent("1 of 2");
  expect(
    within(shown).getByRole("button", { name: "Previous file" }),
  ).toBeDisabled();
  fireEvent.click(within(shown).getByRole("button", { name: "Next file" }));

  expect(shown).toHaveTextContent("docs/logo.png");
  expect(shown).toHaveTextContent("2 of 2");
  expect(
    within(files).getByRole("button", { name: /docs\/logo\.png/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    within(shown).getByRole("button", { name: "Next file" }),
  ).toBeDisabled();
});

it("shows the diff of a long file as hunks under their @@ line, without the far lines", async () => {
  const lines = Array.from({ length: 20 }, (_, index) => ({
    change: "same" as const,
    before: index + 1,
    after: index + 1,
    text: `line ${String(index + 1)}`,
  }));
  host.fileDiff.mockResolvedValue({
    added: 1,
    removed: 1,
    lines: [
      ...lines.slice(0, 9),
      { change: "removed", before: 10, after: null, text: "old ten" },
      { change: "added", before: null, after: 10, text: "new ten" },
      ...lines.slice(10),
    ],
  });
  show();

  const diff = await screen.findByRole("region", {
    name: "Changes to src/login.ts",
  });
  expect(diff).toHaveTextContent("@@ -7,7 +7,7 @@");
  expect(diff).toHaveTextContent("new ten");
  expect(diff).not.toHaveTextContent("line 2");
  expect(diff).not.toHaveTextContent("line 18");
});

function manyFiles(count: number): VariantChanges {
  return {
    ...CHANGES,
    files: Array.from({ length: count }, (_, index) => ({
      path: `src/file-${String(index)}.ts`,
      change: "M" as const,
      added: 1,
      removed: 1,
    })),
  };
}

function scrollTo(top: number): void {
  const scroller = screen.getByTestId("variant-scroll");
  scroller.scrollTop = top;
  fireEvent.scroll(scroller);
}

it("mounts only the changed files near the screen, and still reaches the last one", async () => {
  host.step.mockResolvedValue(stepOf(manyFiles(2000)));
  show();

  const files = await screen.findByRole("region", { name: "Changed files" });
  expect(files).toHaveTextContent("Changed files 2,000");
  expect(within(files).getAllByRole("button").length).toBeLessThan(60);
  scrollTo(2000 * 28);

  fireEvent.click(
    within(files).getByRole("button", { name: /src\/file-1999\.ts/ }),
  );
  expect(screen.getByRole("group", { name: "Shown file" })).toHaveTextContent(
    "2,000 of 2,000",
  );
});

it("keeps the file that has the focus and the one shown while the list scrolls away from them", async () => {
  host.step.mockResolvedValue(stepOf(manyFiles(2000)));
  show();
  const files = await screen.findByRole("region", { name: "Changed files" });
  const third = within(files).getByRole("button", { name: /src\/file-3\.ts/ });
  act(() => {
    third.focus();
  });

  scrollTo(28_000);

  expect(third).toHaveFocus();
  expect(
    within(files).getByRole("button", { name: /src\/file-0\.ts/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    within(files).queryByRole("button", { name: /src\/file-20\.ts/ }),
  ).not.toBeInTheDocument();
});
