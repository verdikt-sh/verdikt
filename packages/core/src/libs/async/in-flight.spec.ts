import { InFlight } from "@repo/core/libs/async/in-flight";
import { describe, expect, it } from "vitest";

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await Promise.resolve();
  }
}

describe("InFlight", () => {
  it("is settled at once when nothing runs", async () => {
    await expect(new InFlight().settled()).resolves.toBeUndefined();
  });

  it("settles once every tracked work is done, not before", async () => {
    const inFlight = new InFlight();
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    const tracked = [
      inFlight.track(() => first.promise),
      inFlight.track(() => second.promise),
    ];
    let settled = false;
    void inFlight.settled().then(() => {
      settled = true;
    });

    first.resolve("first");
    await settle();
    expect(settled).toBe(false);
    second.resolve("second");

    await expect(Promise.all(tracked)).resolves.toEqual(["first", "second"]);
    await settle();
    expect(settled).toBe(true);
  });

  it("settles when a tracked work fails, and gives the failure to its caller", async () => {
    const inFlight = new InFlight();

    const failed = inFlight.track(() =>
      Promise.reject(new Error("server down")),
    );

    await expect(failed).rejects.toThrow("server down");
    await expect(inFlight.settled()).resolves.toBeUndefined();
  });

  it("waits again for work tracked after it settled", async () => {
    const inFlight = new InFlight();
    await inFlight.track(() => Promise.resolve());
    const held = Promise.withResolvers<void>();
    const tracked = inFlight.track(() => held.promise);
    let settled = false;
    void inFlight.settled().then(() => {
      settled = true;
    });

    await settle();
    expect(settled).toBe(false);
    held.resolve();
    await tracked;
    await settle();

    expect(settled).toBe(true);
  });

  it("waits for the second round of work as it did for the first", async () => {
    const inFlight = new InFlight();
    for (const round of ["first", "second"]) {
      const held = Promise.withResolvers<string>();
      const tracked = inFlight.track(() => held.promise);
      let settled = false;
      const waiting = async (): Promise<void> => {
        await inFlight.settled();
        settled = true;
      };
      const waited = waiting();

      await settle();
      expect(settled).toBe(false);
      held.resolve(round);
      await expect(tracked).resolves.toBe(round);
      await waited;

      expect(settled).toBe(true);
    }
  });
});
