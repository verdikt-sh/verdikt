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
      reading.failed("down", {
        at: after(1),
        endedAt: after(2),
        problem: null,
      });
      reading.failed("offline", {
        at: after(3),
        endedAt: after(3),
        problem: null,
      });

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
        reading.failed("down", { at: AT, endedAt: after(1), problem: null });
        return ((reading.nextLookAt?.getTime() ?? 0) - AT.getTime()) / MINUTE;
      });

      expect(waits).toEqual([2, 3, 5, 9, 16, 16]);
    });

    it("comes every minute while there is no network, then grows afresh", () => {
      const reading = readAt(AT);
      const fails = (failure: "down" | "offline"): Date | null => {
        reading.failed(failure, { at: AT, endedAt: AT, problem: null });
        return reading.nextLookAt;
      };

      expect([fails("down"), fails("down"), fails("down")]).toEqual(
        [1, 2, 4].map((minutes) => after(minutes)),
      );
      expect([fails("offline"), fails("offline")]).toEqual([
        after(1),
        after(1),
      ]);
      expect([fails("down"), fails("down")]).toEqual([after(1), after(2)]);
    });

    it("waits one minute again once a look was good, or the user or a wake asked for one", () => {
      const reading = readAt(AT);
      reading.failed("down", { at: AT, endedAt: AT, problem: null });
      reading.failed("down", { at: AT, endedAt: AT, problem: null });
      reading.triesAfresh();
      reading.failed("down", { at: AT, endedAt: AT, problem: null });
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
      reading.failed("down", {
        at: after(1),
        endedAt: after(1),
        problem: null,
      });
      reading.failed("broken", {
        at: after(3),
        endedAt: after(3),
        problem: null,
      });

      expect(reading).toMatchObject({
        failure: "broken",
        failingSince: after(1),
      });
    });

    it("does not count the time with no network against the tool", () => {
      const reading = readAt(AT);
      reading.failed("offline", {
        at: after(1),
        endedAt: after(1),
        problem: null,
      });
      reading.failed("broken", {
        at: after(90),
        endedAt: after(90),
        problem: null,
      });

      expect(reading.failingSince).toEqual(after(90));
    });
  });

  describe("stopped", () => {
    it("has no next look until it is resumed, and keeps where it was", () => {
      const reading = readAt(AT);
      reading.stopped("key-refused", {
        at: after(1),
        endedAt: after(2),
        problem: null,
      });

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
      "is $hasGap $minutes minutes after the last look, at one look every $everyMinutes",
      ({ everyMinutes, minutes, hasGap }) => {
        expect(
          readAt(AT, everyMinutes).hasGap(after(minutes), everyMinutes),
        ).toBe(hasGap);
      },
    );

    it("is none while looks fail, however long the service is out", () => {
      const reading = readAt(AT);
      reading.failed("down", {
        at: after(300),
        endedAt: after(300),
        problem: null,
      });

      expect(reading.hasGap(after(315), 1)).toBe(false);
      expect(reading.hasGap(after(317), 1)).toBe(true);
    });

    it("is none when the user took hours to resume it", () => {
      const reading = readAt(AT);
      reading.stopped("key-refused", {
        at: after(1),
        endedAt: after(1),
        problem: null,
      });
      reading.resume(after(600));

      expect(reading.hasGap(after(600), 1)).toBe(false);
      expect(reading.hasGap(after(617), 1)).toBe(true);
    });

    it("is none before the first reading", () => {
      expect(begun().hasGap(after(600), 1)).toBe(false);
    });
  });

  describe("what it says went wrong", () => {
    const BROKEN = "It printed no JSON.";

    function brokenAt(reading: TriggerReadingAggregate, minutes: number) {
      const at = after(minutes);
      return reading.failed("broken", { at, endedAt: at, problem: BROKEN });
    }

    it("keeps the last reason, until a look is good or the user resumes it", () => {
      const reading = readAt(AT);
      brokenAt(reading, 1);
      expect(reading.problem).toBe(BROKEN);

      reading.read({
        at: after(2),
        everyMinutes: 1,
        keyOwner: "u1",
        isBurst: false,
      });
      expect(reading.problem).toBeNull();

      reading.stopped("key-refused", {
        at: after(3),
        endedAt: after(3),
        problem: "401",
      });
      expect(reading.problem).toBe("401");
      reading.resume(after(4));
      expect(reading.problem).toBeNull();
    });

    it("is worth telling once, after an hour of failing on a broken tool", () => {
      const reading = readAt(AT);

      expect(brokenAt(reading, 1)).toBe(false);
      expect(brokenAt(reading, 60)).toBe(false);
      expect(brokenAt(reading, 61)).toBe(true);
      expect(brokenAt(reading, 76)).toBe(false);
      expect(reading.toldAt).toEqual(after(61));
    });

    it("is not worth telling while the service is down or there is no network", () => {
      const reading = readAt(AT);
      for (const failure of ["down", "offline"] as const) {
        for (const minutes of [1, 90]) {
          const at = after(minutes);
          expect(
            reading.failed(failure, { at, endedAt: at, problem: null }),
          ).toBe(false);
        }
      }
    });

    it("stays told while the network comes and goes, and is told anew once it worked", () => {
      const reading = readAt(AT);
      brokenAt(reading, 1);
      brokenAt(reading, 61);
      reading.failed("offline", {
        at: after(62),
        endedAt: after(62),
        problem: null,
      });
      brokenAt(reading, 63);
      expect(brokenAt(reading, 200)).toBe(false);

      reading.read({
        at: after(201),
        everyMinutes: 1,
        keyOwner: "u1",
        isBurst: false,
      });
      expect(reading.toldAt).toBeNull();
      brokenAt(reading, 202);
      expect(brokenAt(reading, 262)).toBe(true);
    });
  });
});
