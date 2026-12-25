import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import type { WatchdogPort } from "@repo/core/modules/process/adapters/watchdog/watchdog.port";
import { ProcessWatchdogService } from "@repo/core/modules/process/services/process-watchdog/process-watchdog.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RESTART_MS = 1000;
const options = { trees: () => [], restartMs: RESTART_MS };

const TREE = { root: { pid: 5000, startedAtSeconds: 1 }, members: [] };

function serviceOn(port: WatchdogPort): {
  service: ProcessWatchdogService;
  logger: FakeLoggerAdapter;
} {
  const logger = new FakeLoggerAdapter();
  return {
    service: new ProcessWatchdogService(port, new LoggingService(logger)),
    logger,
  };
}

function running(): {
  port: FakeWatchdogAdapter;
  logger: FakeLoggerAdapter;
  service: ProcessWatchdogService;
} {
  const port = new FakeWatchdogAdapter();
  const { service, logger } = serviceOn(port);
  service.ensureRunning(options);
  return { port, logger, service };
}

describe("ProcessWatchdogService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("tries again after a watchdog that could not start", () => {
    const port = new FakeWatchdogAdapter();
    port.failure = "spawn failed";
    const { service, logger } = serviceOn(port);

    service.ensureRunning(options);
    expect(logger.messages("error")).toEqual([
      "process watchdog could not start",
    ]);

    port.failure = null;
    vi.advanceTimersByTime(RESTART_MS);

    expect(port.starts).toBe(1);
  });

  it("gives the trees on record to the watchdog it starts, then every new list, and none while there is no watchdog", () => {
    const port = new FakeWatchdogAdapter();
    const { service } = serviceOn(port);
    service.send([TREE]);

    service.ensureRunning({ ...options, trees: () => [TREE] });
    expect(port.lastTrees).toEqual([TREE]);

    service.send([]);
    expect(port.lastTrees).toEqual([]);

    port.die();
    service.send([TREE]);
    expect(port.lastTrees).toEqual([]);
  });

  it("ignores the exit of a watchdog it already replaced", () => {
    const exits: (() => void)[] = [];
    const port: WatchdogPort = {
      start: (onExit) => {
        exits.push(onExit);
        return { send: () => undefined };
      },
    };
    const { service } = serviceOn(port);
    service.ensureRunning(options);
    exits[0]?.();
    vi.advanceTimersByTime(RESTART_MS);
    expect(exits).toHaveLength(2);

    exits[0]?.();
    vi.advanceTimersByTime(RESTART_MS);

    expect(exits).toHaveLength(2);
  });

  it("starts nothing once stopped", () => {
    const port = new FakeWatchdogAdapter();
    const { service } = serviceOn(port);

    service.stop();
    service.ensureRunning(options);

    expect(port.starts).toBe(0);
  });

  it("does not restart a watchdog that exits after the stop", () => {
    const port = new FakeWatchdogAdapter();
    const { service, logger } = serviceOn(port);
    service.ensureRunning(options);

    service.stop();
    port.die();
    vi.advanceTimersByTime(RESTART_MS);

    expect(port.starts).toBe(1);
    expect(logger.messages("warn")).toEqual([]);
  });

  it("cancels a restart already planned when it stops", () => {
    const port = new FakeWatchdogAdapter();
    const { service } = serviceOn(port);
    service.ensureRunning(options);
    port.die();
    expect(vi.getTimerCount()).toBe(1);

    service.stop();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("ProcessWatchdogService restarts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("restarts a watchdog each time it dies, not only the first", () => {
    const { port } = running();

    port.die();
    vi.advanceTimersByTime(RESTART_MS);
    port.die();
    vi.advanceTimersByTime(RESTART_MS);

    expect(port.starts).toBe(3);
  });

  it("waits the whole delay before restarting, and says so", () => {
    const { port, logger } = running();

    port.die();
    vi.advanceTimersByTime(RESTART_MS - 1);

    expect(port.starts).toBe(1);
    expect(logger.messages("warn")).toEqual([
      "process watchdog stopped, restarting it",
    ]);
  });

  it("never holds two restarts, so a stop cancels the only one", () => {
    const { port, service } = running();

    port.die();
    service.ensureRunning(options);
    port.die();

    expect(vi.getTimerCount()).toBe(1);

    service.stop();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not keep the process alive for a planned restart", () => {
    const planned = vi.spyOn(globalThis, "setTimeout");
    const { port } = running();

    port.die();

    const timer = planned.mock.results.at(-1)?.value as NodeJS.Timeout;
    expect(timer.hasRef()).toBe(false);
  });
});
