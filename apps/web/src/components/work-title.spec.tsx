import type { AutomationList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { automation, occurrence, triggerEvent } from "~/__tests__/automations";
import { WorkHere, WorkTitle } from "~/components/work-title";

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const TITLE = "Client report · 2026-12-25 08h00m";

const host = vi.hoisted(() => ({
  automations: vi.fn<() => Promise<AutomationList>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: { list: () => host.automations() },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
  });
});

beforeEach(() => {
  host.automations.mockReset();
});

function renderCrumbs(): void {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <>
          <WorkTitle taskId={TASK_ID} title={TITLE} />
          <WorkHere taskId={TASK_ID}>approve</WorkHere>
        </>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function crumbs(): (string | null)[][] {
  return screen
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

it("leads from a page of a run up to its task, its automation and the list", async () => {
  const report = automation({
    runs: [occurrence({ task: { id: TASK_ID, place: "live" } })],
  });
  host.automations.mockResolvedValue({ automations: [report] });
  renderCrumbs();
  await screen.findByRole("navigation", { name: "Breadcrumb" });

  expect(crumbs()).toEqual([
    ["Automations", "/automations"],
    ["Client report", `/automations/${report.id}`],
    ["2026-12-25 08h00m", `/tasks/${TASK_ID}`],
  ]);
  expect(screen.getByRole("heading", { name: "approve" })).toBeVisible();
});

it("names the run of an event by its title, in full on hover", async () => {
  host.automations.mockResolvedValue({
    automations: [
      automation({
        runs: [
          occurrence({
            event: triggerEvent(),
            task: { id: TASK_ID, place: "live" },
          }),
        ],
      }),
    ],
  });
  renderCrumbs();

  expect(
    await screen.findByRole("link", { name: "Refund sent twice on retry" }),
  ).toHaveAttribute("title", "Open the task: Refund sent twice on retry");
});

it("names any other task by its title", async () => {
  host.automations.mockResolvedValue({ automations: [] });
  renderCrumbs();
  await screen.findByRole("link");

  expect(crumbs()).toEqual([[TITLE, `/tasks/${TASK_ID}`]]);
});
