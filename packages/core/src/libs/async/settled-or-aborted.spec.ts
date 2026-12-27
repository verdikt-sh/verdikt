import { settledOrAborted } from "@repo/core/libs/async/settled-or-aborted";
import { describe, expect, it } from "vitest";

describe("settledOrAborted", () => {
  it("waits for the work, and says nothing of its failure", async () => {
    const { signal } = new AbortController();

    await expect(
      settledOrAborted(Promise.reject(new Error("failed")), signal),
    ).resolves.toBeUndefined();
    await expect(settledOrAborted(null, signal)).resolves.toBeUndefined();
  });

  it("stops waiting once aborted, before or during the work", async () => {
    const never = new Promise<undefined>(() => undefined);
    const stop = new AbortController();
    const waiting = settledOrAborted(never, stop.signal);
    stop.abort();

    await expect(waiting).resolves.toBeUndefined();
    await expect(settledOrAborted(never, stop.signal)).resolves.toBeUndefined();
  });
});
