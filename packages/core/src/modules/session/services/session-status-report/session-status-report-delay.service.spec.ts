import type { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { SessionStatus } from "@repo/core/modules/session/domain/session/session.types";
import type {
  SessionEventLogService,
  SessionEventRecord,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { DEFAULT_STATUS_REPORT_TIMINGS } from "@repo/core/modules/session/services/session-status-report/session-status-report.config";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import type { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import type {
  QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";
import {
  FakeClockAdapter,
  FakeLoggerAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const INTERRUPTED_MS = 400;
const REPLIED_MS = 2000;

describe("SessionStatusReportService, on its default delays", () => {
  let status: SessionStatus;
  let queue: Promise<unknown>;
  let kept: SessionEventRecord[];
  let reports: SessionStatusReportService;

  beforeEach(() => {
    vi.useFakeTimers();
    status = "working";
    queue = Promise.resolve();
    kept = [];
    const statuses: Pick<
      SessionStatusService,
      "current" | "settled" | "wentOn"
    > = {
      current: () => Promise.resolve(status),
      wentOn: () => Promise.resolve(status),
      settled: (_queued, state) => {
        if (status === "working") {
          status = state === "idle" ? "idle" : "unread";
        }
        return Promise.resolve(status);
      },
    };
    const writer: Pick<SessionWriteService, "run"> = {
      run: <T>(
        sessionId: string,
        work: (queued: QueuedSession) => Promise<T>,
      ) => {
        const done = queue.then(() => work({ sessionId }));
        queue = done;
        return done;
      },
    };
    const log: Pick<SessionEventLogService, "record"> = {
      record: (event) => {
        kept.push(event);
      },
    };
    const events: Pick<EventBus, "publish"> = { publish: () => null };
    reports = new SessionStatusReportService(
      statuses as SessionStatusService,
      writer as SessionWriteService,
      log as SessionEventLogService,
      new ClockService(new FakeClockAdapter()),
      events as EventBus,
      DEFAULT_STATUS_REPORT_TIMINGS,
      new LoggingService(new FakeLoggerAdapter()),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    { state: "idle", delay: INTERRUPTED_MS, expected: "idle" },
    { state: "done", delay: REPLIED_MS, expected: "unread" },
  ] as const)(
    "applies $state only after $delay ms without another report",
    async ({ state, delay, expected }) => {
      reports.reported(SESSION, "idle");
      reports.reported(SESSION, state);

      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(status).toBe("working");
      await vi.advanceTimersByTimeAsync(1);

      expect(status).toBe(expected);
    },
  );

  it("counts the delay again from the last of several reports", async () => {
    reports.reported(SESSION, "idle");
    await vi.advanceTimersByTimeAsync(INTERRUPTED_MS - 1);
    reports.reported(SESSION, "idle");

    await vi.advanceTimersByTimeAsync(INTERRUPTED_MS - 1);

    expect(status).toBe("working");
  });

  it("keeps no session event for a report that ended nothing", async () => {
    status = "unread";

    reports.reported(SESSION, "idle");
    await vi.advanceTimersByTimeAsync(INTERRUPTED_MS);
    await queue;

    expect(kept).toEqual([]);
  });

  it("applies nothing that still waited for its turn when the app quit", async () => {
    const before = Promise.withResolvers<void>();
    queue = before.promise;
    reports.reported(SESSION, "idle");
    await vi.advanceTimersByTimeAsync(INTERRUPTED_MS);

    reports.stop();
    before.resolve();
    await queue;

    expect(status).toBe("working");
  });
});
