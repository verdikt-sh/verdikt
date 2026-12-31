import type { ArchivedRunPage } from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import {
  archivedAutomation,
  occurrence,
  triggerEvent,
} from "~/__tests__/automations";
import { renderAt } from "~/__tests__/render-at";
import { ArchivedRunRow } from "~/features/archived/components/archived-run-row";

const TASK = "0190a4c0-0000-7000-8000-000000000031";

const host = vi.hoisted(() => ({
  runs: vi.fn<() => Promise<ArchivedRunPage>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ automation: { archivedRuns: () => host.runs() } });
});

it("restores a run under the title of its event", async () => {
  host.runs.mockResolvedValue({
    runs: [
      {
        occurrence: occurrence({
          trigger: "event",
          event: triggerEvent(),
          task: { id: TASK, place: "archived" },
        }),
        documentCount: 1,
      },
    ],
  });
  const onRestoreRun = vi.fn<(run: { id: string; title: string }) => void>();
  renderAt({
    path: "/",
    queryClient: new QueryClient(),
    screen: (
      <ArchivedRunRow
        row={{
          kind: "run",
          automation: archivedAutomation(),
          search: "",
          index: 0,
        }}
        restore={{
          blockReason: null,
          underWay: [],
          onRestore: vi.fn(),
          onRestoreRun,
        }}
      />
    ),
  });

  await userEvent.click(await screen.findByRole("button", { name: "Restore" }));

  expect(onRestoreRun).toHaveBeenCalledWith({
    id: TASK,
    title: "Refund sent twice on retry",
  });
});
