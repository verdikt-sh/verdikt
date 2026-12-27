import { describe, expect, it } from "vitest";

import { occurrence } from "~/__tests__/automations";
import { runDestination } from "~/features/automations/lib/run-destination";

const TASK_ID = "00000000-0000-4000-8000-0000000000d1";

describe("where a click on a run leads", () => {
  it("opens the task of a live run", () => {
    expect(
      runDestination(occurrence({ task: { id: TASK_ID, place: "live" } })),
    ).toEqual({ to: "/tasks/$taskId", params: { taskId: TASK_ID } });
  });

  it("opens an archived run where it is, without restoring it", () => {
    expect(
      runDestination(occurrence({ task: { id: TASK_ID, place: "archived" } })),
    ).toEqual({
      to: "/archived/tasks/$archivedTaskId",
      params: { archivedTaskId: TASK_ID },
      search: { from: "automation" },
    });
  });

  it.each(["held", "starting"] as const)(
    "opens the page of a %s run, which has no task yet",
    (status) => {
      const run = occurrence({ status });

      expect(runDestination(run)).toEqual({
        to: "/automations/$automationId/runs/$occurrenceId",
        params: { automationId: run.automationId, occurrenceId: run.id },
      });
    },
  );

  it("leads nowhere when no task was made", () => {
    expect(runDestination(occurrence())).toBeNull();
  });
});
