import { PlacedSlots } from "@repo/core/libs/async/placed-slots";
import { beforeEach, describe, expect, it } from "vitest";

describe("PlacedSlots", () => {
  let patience: PromiseWithResolvers<void>[];
  let started: number[];
  let gates: Map<number, PromiseWithResolvers<void>>;

  beforeEach(() => {
    patience = [];
    started = [];
    gates = new Map();
  });

  function slotsOf(size: number): PlacedSlots {
    return new PlacedSlots(size, () => {
      const wait = Promise.withResolvers<void>();
      patience.push(wait);
      return wait.promise;
    });
  }

  function ask(slots: PlacedSlots, place: number): Promise<void> {
    const gate = Promise.withResolvers<void>();
    gates.set(place, gate);
    return slots.run(place, async () => {
      started.push(place);
      await gate.promise;
    });
  }

  it("runs no more than its size at once, and gives a free slot to the first place among those that wait", async () => {
    const slots = slotsOf(2);
    const asked = new Map([5, 4, 3, 2, 1].map((at) => [at, ask(slots, at)]));
    await Promise.resolve();
    expect(started).toEqual([5, 4]);

    gates.get(4)?.resolve();
    await asked.get(4);
    expect(started).toEqual([5, 4, 1]);

    for (const gate of gates.values()) {
      gate.resolve();
    }
    await Promise.all(asked.values());
    expect(started).toEqual([5, 4, 1, 2, 3]);
  });

  it("lets an earlier place that is expected go first", async () => {
    const slots = slotsOf(1);
    slots.expect(1);
    slots.expect(2);

    const second = ask(slots, 2);
    await Promise.resolve();
    expect(started).toEqual([]);
    const first = ask(slots, 1);
    await Promise.resolve();
    expect(started).toEqual([1]);

    gates.get(1)?.resolve();
    gates.get(2)?.resolve();
    await Promise.all([first, second]);
    expect(started).toEqual([1, 2]);
  });

  it("waits for an earlier place no longer than its patience, then takes the first of those that wait", async () => {
    const slots = slotsOf(2);
    slots.expect(1);
    const late = ask(slots, 3);
    const later = ask(slots, 2);
    await Promise.resolve();
    expect(started).toEqual([]);

    patience[0]?.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toEqual([2, 3]);

    gates.get(2)?.resolve();
    gates.get(3)?.resolve();
    await Promise.all([late, later]);
  });

  it("waits no more for an earlier place that will not come", async () => {
    const slots = slotsOf(1);
    slots.expect(1);
    const second = ask(slots, 2);

    slots.expectNoMore(1);
    gates.get(2)?.resolve();

    await second;
    expect(started).toEqual([2]);
  });

  it("gives back the slot of a work that failed, and is free again once all ended", async () => {
    const slots = slotsOf(1);

    const failed = slots.run(0, () => Promise.reject(new Error("offline")));
    const next = slots.run(1, () => Promise.resolve("next"));

    await expect(failed).rejects.toThrow("offline");
    await expect(next).resolves.toBe("next");
    await expect(slots.run(0, () => Promise.resolve("again"))).resolves.toBe(
      "again",
    );
  });
});
