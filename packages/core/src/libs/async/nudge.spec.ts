import { Nudge } from "@repo/core/libs/async/nudge";
import { describe, expect, it } from "vitest";

async function isHeard(heard: Promise<void>): Promise<boolean> {
  const quiet = Promise.resolve().then(() => Promise.resolve());
  return Promise.race([heard.then(() => true), quiet.then(() => false)]);
}

describe("Nudge", () => {
  it("is heard by everyone who waits for it", async () => {
    const nudge = new Nudge();
    const waiting = [nudge.after(0), nudge.after(0)];

    await expect(isHeard(nudge.after(0))).resolves.toBe(false);
    nudge.ring();

    await expect(Promise.all(waiting)).resolves.toHaveLength(2);
  });

  it("is still heard by one who was busy when it rang", async () => {
    const nudge = new Nudge();
    const seen = nudge.count;
    nudge.ring();

    await expect(isHeard(nudge.after(seen))).resolves.toBe(true);
    await expect(isHeard(nudge.after(nudge.count))).resolves.toBe(false);
  });
});
