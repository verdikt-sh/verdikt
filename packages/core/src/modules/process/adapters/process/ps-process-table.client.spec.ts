import { execFile } from "node:child_process";

import {
  parsePsTable,
  PsProcessTableClient,
} from "@repo/core/modules/process/adapters/process/ps-process-table.client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, execFile: vi.fn(actual.execFile) };
});

type Callback = (error: Error | null, stdout: string) => void;

function hang(
  ...[, , { timeout = 0 }, callback]: [
    string,
    readonly string[],
    { timeout?: number },
    Callback,
  ]
): void {
  if (timeout > 0) {
    setTimeout(() => {
      callback(new Error("ps was stopped"), "");
    }, timeout);
  }
}

describe("PsProcessTableClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up on a ps that never answers", async () => {
    vi.useFakeTimers();
    vi.mocked(execFile).mockImplementationOnce(
      hang as unknown as typeof execFile,
    );
    const outcome = vi.fn<(result: string) => void>();
    new PsProcessTableClient().read().then(
      () => outcome("read"),
      () => outcome("gave up"),
    );

    await vi.runAllTimersAsync();

    expect(outcome).toHaveBeenCalledExactlyOnceWith("gave up");
  });

  it("lists this process with its parent and a start time in the past", async () => {
    const rows = await new PsProcessTableClient().read();

    const self = rows.find((row) => row.pid === process.pid);

    expect(self?.ppid).toBe(process.ppid);
    expect(self?.isZombie).toBe(false);
    expect(self?.startedAtSeconds).toBeLessThanOrEqual(Date.now() / 1000);
    expect(self?.startedAtSeconds).toBeGreaterThan(Date.now() / 1000 - 3600);
  });
});

describe("parsePsTable", () => {
  it("reads rows and marks zombies", () => {
    expect(
      parsePsTable(
        [
          "  123     1   123 Ss   Thu Nov  5 10:00:00 2026",
          "  124   123   123 Z    Thu Nov  5 10:00:01 2026",
          "garbage",
        ].join("\n"),
      ),
    ).toEqual([
      {
        pid: 123,
        ppid: 1,
        pgid: 123,
        startedAtSeconds: Date.UTC(2026, 10, 5, 10, 0, 0) / 1000,
        isZombie: false,
      },
      {
        pid: 124,
        ppid: 123,
        pgid: 123,
        startedAtSeconds: Date.UTC(2026, 10, 5, 10, 0, 1) / 1000,
        isZombie: true,
      },
    ]);
  });
});
