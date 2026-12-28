import type { Amount, TaskCostRead } from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { renderAt } from "~/__tests__/render-at";
import { resetStores } from "~/__tests__/resettable-stores";
import { useCostFeed } from "~/api/cost.queries";
import { TitleDetails } from "~/components/app-shell/title-details";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const NO_PRICE = {
  reason: "no-price",
  sessions: 1,
  taskId: TASK_ID,
  taskTitle: "Fix the login",
  agent: "Claude",
  model: "Preview 7",
} as const;

const host = vi.hoisted(() => ({
  cost: null as TaskCostRead,
  agents: [] as string[],
  listed: vi.fn<() => void>(),
  changed: (): void => undefined,
}));

async function* costChanges() {
  yield { revision: 0 };
  await new Promise<void>((resolve) => {
    host.changed = resolve;
  });
  yield { revision: 1 };
  await new Promise(() => undefined);
}

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    task: {
      list: async () => {
        const { taskListOf } = await import("~/__tests__/task-list");
        host.listed();
        return taskListOf(TASK_ID, host.agents);
      },
    },
    cost: {
      ofTask: () => Promise.resolve(host.cost),
      watchChanges: (() => Promise.resolve(costChanges())) as never,
    },
  });
});

function costing(total: Amount): TaskCostRead {
  return { total, runs: [], steps: [], sessions: [] };
}

function Page() {
  useCostFeed();
  return <TitleDetails taskId={TASK_ID} />;
}

function show(): void {
  renderAt({
    path: "/tasks/$taskId",
    at: `/tasks/${TASK_ID}`,
    queryClient: new QueryClient({
      defaultOptions: { queries: { retry: false } },
    }),
    screen: <Page />,
  });
}

function details(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Details" });
}

beforeEach(() => {
  host.agents = ["claude"];
  host.listed.mockReset();
  resetStores();
});

it("shows the cost of a task under its title, and follows it", async () => {
  host.cost = costing({ usd: 1.5, notKnown: [] });
  show();
  expect(await details()).toHaveTextContent("Cost$1.50");

  host.cost = costing({ usd: 18.49, notKnown: [] });
  act(() => {
    host.changed();
  });

  await waitFor(async () => {
    expect(await details()).toHaveTextContent("Cost$18.49");
  });
});

it("says nothing was spent yet rather than zero", async () => {
  host.cost = costing({ usd: 0, notKnown: [] });
  show();

  expect(await details()).toHaveTextContent("CostNothing yet");
});

it("says a part of the cost is not known, and why", async () => {
  host.cost = costing({ usd: 2, notKnown: [NO_PRICE] });
  show();

  const shown = await details();
  expect(shown).toHaveTextContent("$2.00+ and a part that is not known");
  expect(shown).toHaveTextContent(
    "No public price for Preview 7, so its cost is missing from the total.",
  );
});

it("never shows a cost nobody knows as zero", async () => {
  host.cost = costing({
    usd: null,
    notKnown: [{ ...NO_PRICE, reason: "history-off", model: null }],
  });
  show();

  const shown = await details();
  expect(shown).toHaveTextContent("CostNot known");
  expect(shown).toHaveTextContent(
    "Claude is set to keep no conversations on this device.",
  );
});

it("shows no cost for a colleague's task", async () => {
  host.cost = null;
  show();
  await act(() => Promise.resolve());

  expect(screen.queryByText("Cost")).not.toBeInTheDocument();
});

it("leads to the sessions of the task in Costs", async () => {
  host.cost = costing({ usd: 1.5, notKnown: [] });
  show();

  const link = await screen.findByRole("link", { name: /^Cost/u });
  const { searchParams, pathname } = new URL(
    link.getAttribute("href") ?? "",
    "http://localhost",
  );
  expect(pathname).toBe("/insights");
  expect(searchParams.get("by")).toBe("session");
  expect(searchParams.get("date")).toBe("all");
  expect(searchParams.get("where")).toContain("task");
});

it.each([
  ["claude", 0],
  ["codex", 1.5],
])("shows the cost of a task of %s that spent %d", async (agent, usd) => {
  host.agents = [agent];
  host.cost = costing({ usd, notKnown: [] });
  show();

  expect(await screen.findByText("Cost")).toBeVisible();
});

it("shows no cost for a task whose agents tell none", async () => {
  host.agents = ["codex"];
  host.cost = costing({ usd: 0, notKnown: [] });
  show();

  await waitFor(() => {
    expect(host.listed).toHaveBeenCalled();
  });
  await waitFor(() => {
    expect(screen.queryByText("Cost")).not.toBeInTheDocument();
  });
});
