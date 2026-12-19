import { FlowEventVO } from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import { describe, expect, it } from "vitest";

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const EVENTS_AT_ONE_INSTANT = 2000;

function finishAt(at: Date, last: FlowEventVO | null): FlowEventVO {
  return FlowEventVO.after(last, {
    seq: null,
    content: { type: "finish", payload: { status: "success" } },
    at,
  });
}

describe("FlowEventVO.after", () => {
  it("gives each event recorded at the same instant an id after the last one", () => {
    const at = new Date("2026-12-19T10:00:00.000Z");
    const ids: string[] = [];
    let last: FlowEventVO | null = null;

    for (let index = 0; index < EVENTS_AT_ONE_INSTANT; index += 1) {
      last = finishAt(at, last);
      ids.push(last.id);
    }

    expect(ids.every((id) => UUID_V7.test(id))).toBe(true);
    expect(
      ids.every((id, index) => index === 0 || id > (ids[index - 1] ?? "")),
    ).toBe(true);
    expect(ids.every((id) => id.startsWith("01a28dbe-7900"))).toBe(true);
  });

  it("starts a new id from the clock once the millisecond changes", () => {
    const first = finishAt(new Date("2026-12-19T10:00:00.000Z"), null);
    const next = finishAt(new Date("2026-12-19T10:00:00.001Z"), first);

    expect(next.id.slice(0, 13)).toBe("01a28dbe-7901");
  });
});
