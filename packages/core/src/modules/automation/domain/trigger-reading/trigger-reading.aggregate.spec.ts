import { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2027-01-04T06:00:00.000Z");
const MINUTE = 60_000;

function after(minutes: number, from = AT): Date {
  return new Date(from.getTime() + minutes * MINUTE);
}

function begun(): TriggerReadingAggregate {
  return TriggerReadingAggregate.begin("automation", AT);
}

function readAt(at: Date, everyMinutes = 1): TriggerReadingAggregate {
  const reading = begun();
  reading.read({ at, everyMinutes, keyOwner: "u1", isBurst: false });
  return reading;
}

describe("TriggerReadingAggregate", () => {
  describe("what a look asks for", () => {
    it("asks for the last 24 hours at the first reading", () => {
      expect(begun().isFirst).toBe(true);
      expect(begun().sinceAt(AT)).toEqual(new Date("2027-01-03T06:00:00.000Z"));
    });

    it("asks from 10 minutes before the last good look", () => {
      const reading = readAt(AT);

      expect(reading.isFirst).toBe(false);
      expect(reading.sinceAt(after(1))).toEqual(
        new Date("2027-01-04T05:50:00.000Z"),
      );
    });

    it("keeps asking from the last good look while looks fail", () => {
      const reading = readAt(AT);
      reading.failed("down", { at: after(1), endedAt: after(2) });
      reading.failed("offline", { at: after(3), endedAt: after(3) });

      expect(reading.sinceAt(after(60))).toEqual(
        new Date("2027-01-04T05:50:00.000Z"),
      );
    });

    it("never asks from a time ahead when the clock went back", () => {
      const reading = readAt(after(600));

      expect(reading.sinceAt(AT)).toEqual(new Date("2027-01-04T05:50:00.000Z"));
      expect(reading.isDue(AT)).toBe(true);
    });
  });

  describe("when the next look is", () => {
    it("is at once at first, then every so many minutes from the start of a look", () => {
      expect(begun().isDue(AT)).toBe(true);
      const reading = readAt(AT, 5);

      expect(reading.nextLookAt).toEqual(after(5));
      expect(reading.isDue(after(4))).toBe(false);
      expect(reading.isDue(after(5))).toBe(true);
    });

    it("comes later and later while looks fail: 1, 2, 4, 8, then 15 minutes", () => {
      const reading = readAt(AT);
      const waits = Array.from({ length: 6 }, () => {
        reading.failed("down", { at: AT, endedAt: after(1) });
        return ((reading.nextLookAt?.getTime() ?? 0) - AT.getTime()) / MINUTE;
      });

      expect(waits).toEqual([2, 3, 5, 9, 16, 16]);
    });

    it("waits one minute again once a look was good, or the user or a wake asked for one", () => {
      const reading = readAt(AT);
      reading.failed("down", { at: AT, endedAt: AT });
      reading.failed("down", { at: AT, endedAt: AT });
      reading.triesAfresh();
      reading.failed("down", { at: AT, endedAt: AT });
      expect(reading.nextLookAt).toEqual(after(1));

      reading.read({
        at: AT,
        everyMinutes: 1,
        keyOwner: null,
        isBurst: false,
      });
      expect(reading).toMatchObject({
        failure: null,
        failingSince: null,
        tries: 0,
      });
    });
  });

  describe("since when it fails", () => {
    it("counts from the first failure in a row, whether the service is down or the answer broken", () => {
      const reading = readAt(AT);
      reading.failed("down", { at: after(1), endedAt: after(1) });
      reading.failed("broken", { at: after(3), endedAt: after(3) });

      expect(reading).toMatchObject({
        failure: "broken",
        failingSince: after(1),
      });
    });

    it("does not count the time with no network against the tool", () => {
      const reading = readAt(AT);
      reading.failed("offline", { at: after(1), endedAt: after(1) });
      reading.failed("broken", { at: after(90), endedAt: after(90) });

      expect(reading.failingSince).toEqual(after(90));
    });
  });

  describe("stopped", () => {
    it("has no next look until it is resumed, and keeps where it was", () => {
      const reading = readAt(AT);
      reading.stopped("key-refused", { at: after(1), endedAt: after(2) });

      expect(reading).toMatchObject({
        stop: "key-refused",
        stoppedAt: after(2),
        nextLookAt: null,
      });
      expect(reading.isDue(after(600))).toBe(false);

      expect(reading.resume(after(600))).toBe(true);
      expect(reading).toMatchObject({
        stop: null,
        stoppedAt: null,
        resumedAt: after(600),
      });
      expect(reading.isDue(after(600))).toBe(true);
      expect(reading.sinceAt(after(600))).toEqual(
        new Date("2027-01-04T05:50:00.000Z"),
      );
    });

    it("has nothing to resume when it is not stopped", () => {
      expect(readAt(AT).resume(after(1))).toBe(false);
    });

    it("stops on a burst, which is a good look all the same", () => {
      const reading = readAt(AT);
      reading.read({
        at: after(1),
        everyMinutes: 1,
        keyOwner: "u1",
        isBurst: true,
      });

      expect(reading).toMatchObject({ stop: "burst", stoppedAt: after(1) });
      expect(reading.sinceAt(after(20))).toEqual(
        new Date("2027-01-04T05:51:00.000Z"),
      );
    });
  });

  describe("a gap", () => {
    it.each([
      { everyMinutes: 1, minutes: 16, hasGap: false },
      { everyMinutes: 1, minutes: 17, hasGap: true },
      { everyMinutes: 30, minutes: 45, hasGap: false },
      { everyMinutes: 30, minutes: 46, hasGap: true },
    ])(
      "is $hasGap $minutes minutes after the last good look, at one look every $everyMinutes",
      ({ everyMinutes, minutes, hasGap }) => {
        expect(
          readAt(AT, everyMinutes).hasGap(after(minutes), everyMinutes),
        ).toBe(hasGap);
      },
    );

    it("is none before the first reading", () => {
      expect(begun().hasGap(after(600), 1)).toBe(false);
    });
  });
});
