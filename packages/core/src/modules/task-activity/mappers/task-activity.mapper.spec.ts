import { activityOf } from "@repo/core/modules/task-activity/mappers/task-activity.mapper";
import { describe, expect, it } from "vitest";

const FIELDS = {
  flow_name: "ship",
  personal: false,
  run_status: "running",
  step_name: "review",
  step_round: 1,
  step_index: 4,
  step_count: 8,
  sessions: 3,
  working: 1,
  needs_input: 0,
  failed: 0,
};

describe("the activity of a task, read from its row", () => {
  it("shows the flow of a run status this app knows", () => {
    expect(activityOf(FIELDS).flow).toMatchObject({
      name: "ship",
      status: "running",
      step: "review",
    });
  });

  it("shows no flow for a run status a newer app sent, never one it was not, and keeps the counts", () => {
    const activity = activityOf({ ...FIELDS, run_status: "paused" });

    expect(activity.flow).toBeNull();
    expect(activity).toMatchObject({ sessions: 3, working: 1, failed: 0 });
  });
});
