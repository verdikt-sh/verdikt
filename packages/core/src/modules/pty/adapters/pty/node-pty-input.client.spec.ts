import { NodePtyInput } from "@repo/core/modules/pty/adapters/pty/node-pty-input.client";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function failure(code: string): Error {
  return Object.assign(new Error(`${code}: write`), { code });
}

class Kernel {
  public room = Number.POSITIVE_INFINITY;
  public closed = false;
  public error: Error | null = null;
  public calls = 0;
  public readonly received: Buffer[] = [];
  public readonly pid = 4242;
  public readonly fd = 7;

  public readonly isClosed = (): boolean => this.closed;

  public readonly writeNow = (_fd: number, bytes: Buffer): number => {
    this.calls += 1;
    if (this.error !== null) {
      throw this.error;
    }
    if (this.room === 0) {
      throw failure("EAGAIN");
    }
    const taken = Buffer.from(bytes.subarray(0, this.room));
    this.room -= taken.length;
    this.received.push(taken);
    return taken.length;
  };

  public text(): string {
    return Buffer.concat(this.received).toString("utf8");
  }
}

describe("NodePtyInput", () => {
  let kernel: Kernel;
  let logger: FakeLoggerAdapter;
  let input: NodePtyInput;

  beforeEach(() => {
    vi.useFakeTimers();
    kernel = new Kernel();
    logger = new FakeLoggerAdapter();
    input = new NodePtyInput(kernel, logger, kernel.writeNow);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes before it returns, so nothing is left to land after a close", () => {
    input.write("a");

    expect(kernel.text()).toBe("a");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the order and every byte when a character is cut in two", () => {
    kernel.room = 2;
    input.write("é€😀");
    input.write("z");

    while (kernel.text() !== "é€😀z") {
      expect(vi.getTimerCount()).toBe(1);
      kernel.room = 1;
      vi.advanceTimersByTime(20);
    }

    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks a program that never reads about sixty times a second, no more", () => {
    kernel.room = 0;
    input.write("a");
    vi.advanceTimersByTime(1000);
    kernel.calls = 0;

    vi.advanceTimersByTime(1000);

    expect(kernel.calls).toBeGreaterThan(50);
    expect(kernel.calls).toBeLessThan(70);
  });

  it("reaches a program that starts to read again within 16 ms", () => {
    kernel.room = 0;
    input.write("abc");
    vi.advanceTimersByTime(1000);

    kernel.room = 3;
    vi.advanceTimersByTime(16);

    expect(kernel.text()).toBe("abc");
  });

  it("lets the other terminals in between two parts of a long paste", () => {
    const paste = "x".repeat(200_000);

    input.write(paste);

    expect(kernel.text().length).toBeLessThan(paste.length);
    vi.runAllTimers();
    expect(kernel.text()).toBe(paste);
  });

  it("drops what was waiting once the terminal closed", () => {
    kernel.room = 0;
    input.write("held");

    kernel.closed = true;
    kernel.room = 100;
    vi.runAllTimers();
    input.write("after");

    expect(kernel.text()).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs any other failure without throwing, drops what waited and takes what comes next", () => {
    kernel.room = 0;
    input.write("held");
    kernel.error = failure("ENXIO");

    vi.runAllTimers();

    expect(logger.entries).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "writing to a terminal failed",
        fields: { pid: 4242, error: "ENXIO: write" },
      }),
    ]);
    kernel.error = null;
    kernel.room = 100;
    input.write("next");
    expect(kernel.text()).toBe("next");
  });

  it("says nothing when the program has just ended", () => {
    kernel.error = failure("EIO");

    input.write("a");

    expect(logger.entries).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
