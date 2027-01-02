import { EventQueueDomainService } from "@repo/core/modules/automation/domain/services/event-queue/event-queue.domain-service";
import { describe, expect, it } from "vitest";

const NOW = new Date("2027-01-04T06:00:00.000Z");

function minutesAgo(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * 60_000);
}

describe("EventQueueDomainService", () => {
  const queue = new EventQueueDomainService();

  it("keeps the next event waiting while a run works", () => {
    expect(queue.keepsItsPlace("working")).toBe(true);
  });

  it.each(["waiting", "interrupted"] as const)(
    "lets the next event start while a run is %s, which only the user can end",
    (status) => {
      expect(queue.keepsItsPlace(status)).toBe(false);
    },
  );

  it.each(["done", "failed", "canceled"] as const)(
    "lets the next event start once a run is %s",
    (status) => {
      expect(queue.keepsItsPlace(status)).toBe(false);
    },
  );

  it("counts the runs of the last hour, or since the user resumed the trigger", () => {
    expect(queue.countedSince(NOW, null)).toEqual(minutesAgo(60));
    expect(queue.countedSince(NOW, minutesAgo(90))).toEqual(minutesAgo(60));
    expect(queue.countedSince(NOW, minutesAgo(5))).toEqual(minutesAgo(5));
  });

  it("lets 20 runs start, and stops before the next one", () => {
    expect(queue.isTooMany(19)).toBe(false);
    expect(queue.isTooMany(20)).toBe(true);
  });
});
