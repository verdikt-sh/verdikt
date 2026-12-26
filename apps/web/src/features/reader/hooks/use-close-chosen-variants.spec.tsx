import type { TaskRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useCloseChosenVariants } from "~/features/reader/hooks/use-close-chosen-variants";
import { taskRunsQuery } from "~/lib/host-queries";
import { rememberPanel } from "~/lib/task-panels";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({});
});

let taskId = "";

beforeEach(() => {
  taskId = crypto.randomUUID();
});
const RUNS = ".verdikt/runs";

type Kept = NonNullable<TaskRun["steps"][number]["variants"]>[number]["kept"];

function stepOf(dir: string, kept: Kept) {
  return { variants: [{ dir: `${RUNS}/${dir}`, kept }] };
}

function closedAmong(tabs: string[], steps: unknown[]): string[] {
  const queryClient = new QueryClient();
  const queryKey: readonly unknown[] = taskRunsQuery([taskId]).queryKey;
  queryClient.setQueryData(queryKey, {
    runs: [{ steps }],
  });
  const leaveOutAll = vi.fn<(paths: readonly string[]) => void>();
  renderHook(
    () => {
      useCloseChosenVariants({ taskId, tabs }, { leaveOutAll });
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  return leaveOutAll.mock.calls.flatMap(([paths]) => [...paths]);
}

it("closes the changes and the documents of the variants once one is kept, and nothing else", () => {
  expect(
    closedAmong(
      [
        "docs/plan.md",
        `${RUNS}/ship-1/try/careful/`,
        `${RUNS}/ship-1/try/terse/plan.md`,
        `${RUNS}/ship-1/again/careful/`,
      ],
      [
        { ...stepOf("ship-1/try/careful", "kept"), sub: null },
        { ...stepOf("ship-1/again/careful", null), sub: null },
      ],
    ),
  ).toEqual([
    `${RUNS}/ship-1/try/careful/`,
    `${RUNS}/ship-1/try/terse/plan.md`,
  ]);
});

it("closes them for a choice made inside a sub-flow", () => {
  expect(
    closedAmong(
      [`${RUNS}/deep-1/try/careful/`],
      [
        {
          variants: null,
          sub: { steps: [stepOf("deep-1/try/careful", "kept")] },
        },
      ],
    ),
  ).toEqual([`${RUNS}/deep-1/try/careful/`]);
});

it("leaves the tabs open while the choice waits", () => {
  expect(
    closedAmong(
      [`${RUNS}/ship-1/try/careful/`],
      [{ ...stepOf("ship-1/try/careful", null), sub: null }],
    ),
  ).toEqual([]);
});

it("leaves the tabs of a step played again open, whatever was kept before", () => {
  expect(
    closedAmong(
      [`${RUNS}/ship-1/try/careful/`],
      [
        { ...stepOf("ship-1/try/careful", "kept"), sub: null },
        { ...stepOf("ship-1/try/careful", null), sub: null },
      ],
    ),
  ).toEqual([]);
});

it("closes them once: a tab opened again after the choice stays, and closes again only after another choice", () => {
  const tabs = [`${RUNS}/ship-1/try/careful/`];
  const chosen = [{ ...stepOf("ship-1/try/careful", "kept"), sub: null }];
  const waiting = [{ ...stepOf("ship-1/try/careful", null), sub: null }];

  expect(closedAmong([], chosen)).toEqual([]);
  expect(closedAmong(tabs, chosen)).toEqual([]);
  expect(closedAmong(tabs, [])).toEqual([]);
  expect(closedAmong(tabs, waiting)).toEqual([]);
  expect(closedAmong(tabs, chosen)).toEqual(tabs);
});

it("waits for the tabs a task gets back before it counts the choice as handled", () => {
  const path = `${RUNS}/ship-1/try/careful/`;
  const chosen = [{ ...stepOf("ship-1/try/careful", "kept"), sub: null }];
  rememberPanel(taskId, { tabs: [path], doc: path });

  expect(closedAmong([], chosen)).toEqual([]);
  expect(closedAmong([path], chosen)).toEqual([path]);
  expect(closedAmong([path], chosen)).toEqual([]);
});

it("remembers what it closed when Verdikt opens again", async () => {
  const path = `${RUNS}/ship-1/try/careful/`;
  expect(
    closedAmong(
      [path],
      [{ ...stepOf("ship-1/try/careful", "kept"), sub: null }],
    ),
  ).toEqual([path]);

  vi.resetModules();
  const again = await import("~/features/reader/lib/closed-choices");

  expect(again.closedChoicesOf(taskId)).toEqual([`${RUNS}/ship-1/try`]);
});
