import {
  type KindAnswer,
  SendingStateAggregate,
} from "@repo/core/modules/device-storage/domain/sending-state/sending-state.aggregate";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const ME = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const OTHER = "0193f5a0-7c1e-7a00-8000-0000000000a2";
const FIRST = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-02T10:00:00.000Z");
const LAST = new Date("2026-12-03T10:00:00.000Z");

const SENT: KindAnswer = {
  kind: "load",
  sends: true,
  rule: "choice",
  isFull: false,
};
const NOT_SENT: KindAnswer = { ...SENT, sends: false };

function begun(answer: KindAnswer): SendingStateAggregate {
  return SendingStateAggregate.of({
    orgId: ORG,
    memberId: ME,
    answers: [answer],
    at: FIRST,
  });
}

function next(
  state: SendingStateAggregate,
  {
    at = LATER,
    memberId = ME,
    ...answer
  }: KindAnswer & {
    at?: Date;
    memberId?: string;
  },
): SendingStateAggregate {
  const followed = state.followed({ memberId, answers: [answer], at });
  if (followed === null) throw new Error("nothing changed");
  return followed;
}

describe("SendingStateAggregate", () => {
  it("owes no past for what was already sent the first time it is seen", () => {
    const state = begun(SENT);

    expect(state.since("load")).toEqual(FIRST);
    expect(state.pastOwed("load")).toBeNull();
  });

  it("changes nothing for the same answers", () => {
    expect(
      begun(SENT).followed({ memberId: ME, answers: [SENT], at: LATER }),
    ).toBeNull();
  });

  it("sends from the moment it is turned on, and owes the past", () => {
    const state = next(begun(NOT_SENT), SENT);

    expect(state.since("load")).toEqual(LATER);
    expect(state.pastOwed("load")).toBe(1);
  });

  it("sends the load from the return on after the organization was left, and nothing else changes", () => {
    const left = begun(SENT).left(LATER);

    expect(left?.since("load")).toBeNull();
    expect(left?.left(LAST)).toBeNull();
    expect(begun(NOT_SENT).left(LATER)).toBeNull();
    expect(begun({ ...SENT, kind: "costs" }).left(LATER)).toBeNull();
    if (left === null) throw new Error("the load was not sent");
    expect(next(left, { ...SENT, at: LAST }).since("load")).toEqual(LAST);
  });

  it("owes nothing while turned off, and all of it once turned on again", () => {
    const off = next(next(begun(NOT_SENT), SENT), NOT_SENT);
    expect(off.since("load")).toBeNull();
    expect(off.pastOwed("load")).toBeNull();

    const on = next(off, { ...SENT, at: LAST });
    expect(on.since("load")).toEqual(LAST);
    expect(on.pastOwed("load")).toBe(2);
  });

  it("owes the past of a kind sent by choice that becomes required", () => {
    const chosen: KindAnswer = {
      kind: "conversations",
      sends: true,
      rule: "choice",
      isFull: false,
    };
    const state = next(begun(chosen), { ...chosen, rule: "required" });

    expect(state.since("conversations")).toEqual(FIRST);
    expect(state.pastOwed("conversations")).toBe(1);
  });

  it.each([
    { kind: "conversations", owed: 1 },
    { kind: "usage", owed: null },
  ] as const)(
    "owes $owed past of the $kind the server has room for again",
    ({ kind, owed }) => {
      const answer: KindAnswer = { ...SENT, kind, isFull: true };
      const full = begun(answer);
      expect(full.pastOwed(kind)).toBeNull();

      expect(next(full, { ...answer, isFull: false }).pastOwed(kind)).toBe(
        owed,
      );
    },
  );

  it("does not take the past of an earlier turn for the one asked since", () => {
    const first = next(begun(NOT_SENT), SENT);
    const again = next(next(first, NOT_SENT), SENT);

    const settled = again.withPastSent({ kind: "load", asked: 1 }, LAST);
    expect(settled?.pastOwed("load")).toBe(2);
    expect(
      settled?.withPastSent({ kind: "load", asked: 2 }, LAST)?.pastOwed("load"),
    ).toBeNull();
    expect(settled?.withPastSent({ kind: "load", asked: 1 }, LAST)).toBeNull();
  });

  it("starts over for another member, whose own past may still be owed", () => {
    const state = next(next(begun(NOT_SENT), SENT), {
      ...SENT,
      memberId: OTHER,
      at: LAST,
    });

    expect(state.memberId).toBe(OTHER);
    expect(state.since("load")).toEqual(LAST);
    expect(state.pastOwed("load")).toBe(1);
  });

  it("keeps what it knew of a kind left out", () => {
    const state = next(begun(SENT), {
      kind: "usage",
      sends: true,
      rule: "required",
      isFull: false,
    });

    expect(state.since("load")).toEqual(FIRST);
    expect(state.pastOwed("usage")).toBeNull();
  });
});
