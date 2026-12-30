import { writeSync } from "node:fs";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

const TURN_MAX_BYTES = 64 * 1024;
const READING_MAX_MS = 5;
const FULL_RETRY_MIN_MS = 1;
const FULL_RETRY_MAX_MS = 16;

export interface NodePtyDescriptor {
  readonly pid: number;
  readonly fd: number;
  isClosed: () => boolean;
}

function codeOf(error: unknown): unknown {
  return error instanceof Error ? Reflect.get(error, "code") : null;
}

export class NodePtyInput {
  private readonly waiting: Buffer[] = [];
  private isRetrying = false;
  private retryMs = FULL_RETRY_MIN_MS;
  private takenAt = Number.NEGATIVE_INFINITY;

  public constructor(
    private readonly descriptor: NodePtyDescriptor,
    private readonly logger: Pick<LoggerPort, "warn">,
    private readonly writeNow: (fd: number, bytes: Buffer) => number = (
      fd,
      bytes,
    ) => writeSync(fd, bytes),
  ) {}

  public write(text: string): void {
    if (text === "" || this.descriptor.isClosed()) {
      return;
    }
    this.waiting.push(Buffer.from(text));
    if (!this.isRetrying) {
      this.flush();
    }
  }

  private flush(): void {
    if (this.descriptor.isClosed()) {
      this.waiting.length = 0;
      return;
    }
    let room = TURN_MAX_BYTES;
    for (let next = this.waiting[0]; next; next = this.waiting[0]) {
      const written = this.take(next.subarray(0, room));
      if (written === 0) {
        this.retryWhenFull();
        return;
      }
      this.retryMs = FULL_RETRY_MIN_MS;
      this.takenAt = performance.now();
      room -= written;
      if (written < next.length) {
        this.waiting[0] = next.subarray(written);
      } else {
        this.waiting.shift();
      }
      if (room === 0) {
        this.retryIn(0);
        return;
      }
    }
  }

  private take(bytes: Buffer): number {
    try {
      return this.writeNow(this.descriptor.fd, bytes);
    } catch (error) {
      const code = codeOf(error);
      if (code === "EAGAIN") {
        return 0;
      }
      this.waiting.length = 0;
      if (code !== "EIO") {
        this.logger.warn("writing to a terminal failed", {
          pid: this.descriptor.pid,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return 0;
    }
  }

  private retryWhenFull(): void {
    if (this.waiting.length === 0) {
      return;
    }
    if (performance.now() - this.takenAt < READING_MAX_MS) {
      this.retryIn(0);
      return;
    }
    this.retryIn(this.retryMs);
    this.retryMs = Math.min(FULL_RETRY_MAX_MS, this.retryMs * 2);
  }

  private retryIn(delayMs: number): void {
    this.isRetrying = true;
    const retry = (): void => {
      this.isRetrying = false;
      this.flush();
    };
    if (delayMs === 0) {
      setImmediate(retry);
    } else {
      setTimeout(retry, delayMs);
    }
  }
}
