import { PendingEventsVO } from "@repo/core/modules/flow/domain/flow-run/pending-events/pending-events.vo";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-19T08:00:00.000Z");
const STEP = { stepId: "ask", round: 0, sessionId: null, seq: 1 };

describe("PendingEventsVO", () => {
  it("appends each event in order, ids rising", () => {
    const pending = PendingEventsVO.none()
      .started(STEP, AT)
      .suspended(1, AT)
      .resumed(1, AT)
      .ended({ seq: 1, status: "success", at: AT })
      .finished("success", AT);

    expect(pending.events.map(({ content }) => content)).toEqual([
      {
        type: "step-start",
        payload: { stepId: "ask", round: 0, sessionId: null },
      },
      { type: "suspended", payload: { status: "suspended" } },
      { type: "resumed", payload: { status: "running" } },
      { type: "step-result", payload: { status: "success" } },
      { type: "finish", payload: { status: "success" } },
    ]);
    const ids = pending.events.map(({ id }) => id);
    expect(ids).toEqual(ids.toSorted());
    expect(pending.events.at(-1)?.seq).toBeNull();
  });

  it("drops the events of a step taken back and remembers the step", () => {
    const removed = {
      seq: 1,
      events: [{ type: "step-start" as const, seq: 1 }],
    };
    const pending = PendingEventsVO.none()
      .started(STEP, AT)
      .suspended(1, AT)
      .without(removed);

    expect(pending.events.map(({ content }) => content.type)).toEqual([
      "suspended",
    ]);
    expect(pending.takenBack).toEqual([removed]);
  });
});
