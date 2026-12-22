import type { SubFlowRunResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import { toSubFlowRun } from "@repo/host/rpc/mappers/flow-sub-flow.mapper";
import { describe, expect, it } from "vitest";

describe("toSubFlowRun", () => {
  it.each<{ stop: SubFlowRunResponseDto["stop"] }>([
    { stop: null },
    { stop: { kind: "answer", answer: "maybe" } },
    { stop: { kind: "limit", max: 2, target: "build" } },
    { stop: { kind: "failed" } },
    { stop: { kind: "needs", steps: ["build"] } },
    { stop: { kind: "paused" } },
  ])("carries why the child run waits: $stop.kind", ({ stop }) => {
    expect(
      toSubFlowRun({
        runId: "child",
        flowName: "final",
        status: "waiting",
        stop,
        paused: false,
        stepIndex: 0,
        stepCount: 1,
        steps: [],
      }).stop,
    ).toEqual(stop);
  });
});
