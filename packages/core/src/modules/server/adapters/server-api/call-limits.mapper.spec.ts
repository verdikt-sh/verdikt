import {
  callLimits,
  callTimeLimitMs,
} from "@repo/core/modules/server/adapters/server-api/call-limits.mapper";
import { describe, expect, it } from "vitest";

const MIB = 1024 * 1024;

describe("callTimeLimitMs", () => {
  it.each([
    { sent: "nothing", bytes: 0, limit: 10_000 },
    { sent: "a push of 4 MiB", bytes: 4 * MIB, limit: 74_000 },
    {
      sent: "more than Node lets a request last",
      bytes: 100 * MIB,
      limit: 290_000,
    },
  ])("gives $sent its time", ({ bytes, limit }) => {
    expect(callTimeLimitMs(10_000, bytes)).toBe(limit);
  });
});

describe("callLimits", () => {
  it("tells a call that was stopped from one that failed", () => {
    const stop = new AbortController();
    const limits = callLimits(10_000, { signal: stop.signal });

    expect(limits.lossOf(new TypeError("fetch failed"))).toBe("network");
    expect(limits.lossOf(new SyntaxError("not JSON"))).toBe("unreadable");
    stop.abort();
    expect(limits.signal.aborted).toBe(true);
    expect(limits.lossOf(new TypeError("fetch failed"))).toBe("stopped");
  });

  it.each([
    { call: "that sent nothing", options: {}, loss: "timeout" },
    {
      call: "sized by what it sent",
      options: { sentBytes: 1 },
      loss: "outlasted",
    },
  ])("says a call $call went past its time", async ({ options, loss }) => {
    const limits = callLimits(1, options);
    await new Promise((resolve) => {
      setTimeout(resolve, 40);
    });

    expect(limits.lossOf(new Error("aborted"))).toBe(loss);
  });
});
