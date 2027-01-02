import {
  callLimits,
  callTimeLimitMs,
  readTimeLimitMs,
} from "@repo/core/modules/server/adapters/server-api/call-limits.mapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MIB = 1024 * 1024;

function answerSentEvery(ms: number, bytes: number) {
  let sent = 0;
  let cancelled = false;
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull: (controller) =>
      new Promise((resolve) => {
        setTimeout(() => {
          if (cancelled) {
            resolve();
            return;
          }
          sent += 1;
          controller.enqueue(new Uint8Array(1));
          if (sent === bytes) {
            controller.close();
          }
          resolve();
        }, ms);
      }),
    cancel: () => {
      cancelled = true;
    },
  });
  return { response: new Response(source), cancelled: () => cancelled };
}

function freezeFor(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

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

describe("readTimeLimitMs", () => {
  it.each([
    { received: "a trickle", bytes: 100, limit: 290_002 },
    { received: "a document of 25 MiB", bytes: 25 * MIB, limit: 690_000 },
  ])("gives $received its time", ({ bytes, limit }) => {
    expect(readTimeLimitMs(bytes)).toBe(limit);
  });
});

describe("callLimits while an answer is read", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lets an answer last past the limit of a call while its bytes keep coming", async () => {
    const limits = callLimits(10_000);
    const { response } = answerSentEvery(9_000, 5);
    const read = limits.whileReading(response).arrayBuffer();
    await vi.advanceTimersByTimeAsync(50_000);

    await expect(read).resolves.toHaveProperty("byteLength", 5);
    expect(limits.signal.aborted).toBe(false);
    limits.end();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up on an answer that goes silent, and cancels it", async () => {
    const limits = callLimits(10_000);
    const { response, cancelled } = answerSentEvery(10_001, 5);
    const read = limits
      .whileReading(response)
      .arrayBuffer()
      .catch((error: unknown) => limits.lossOf(error));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(limits.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(read).resolves.toBe("timeout");
    expect(cancelled()).toBe(true);
  });

  it("reads the bytes that waited while the machine slept before it counts them as missing", async () => {
    vi.useRealTimers();
    const limits = callLimits(300);
    const { readable, writable } = new TransformStream<
      Uint8Array<ArrayBuffer>,
      Uint8Array<ArrayBuffer>
    >();
    const read = limits.whileReading(new Response(readable)).arrayBuffer();
    freezeFor(600);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    const writer = writable.getWriter();
    await writer.write(new Uint8Array(1));
    await writer.close();

    await expect(read).resolves.toHaveProperty("byteLength", 1);
    limits.end();
  });

  it("gives up in the end on an answer that only trickles", async () => {
    const limits = callLimits(10_000);
    const { response, cancelled } = answerSentEvery(5_000, 1_000);
    const read = limits
      .whileReading(response)
      .arrayBuffer()
      .catch((error: unknown) => limits.lossOf(error));
    await vi.advanceTimersByTimeAsync(290_000);
    expect(limits.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);

    await expect(read).resolves.toBe("timeout");
    expect(cancelled()).toBe(true);
  });

  it("keeps an answer that has no body as it is", () => {
    const limits = callLimits(10_000);
    const empty = new Response(null, { status: 204 });

    expect(limits.whileReading(empty)).toBe(empty);
    limits.end();
  });
});
