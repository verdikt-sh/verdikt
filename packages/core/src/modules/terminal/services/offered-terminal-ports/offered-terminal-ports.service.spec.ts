import { EventEmitter } from "node:events";

import {
  OFFERED_TERMINAL_PORT_TIMEOUT_MS,
  OfferedTerminalPortsService,
} from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function fakePort() {
  return Object.assign(new EventEmitter(), {
    postMessage: vi.fn(),
    start: vi.fn(),
    close: vi.fn(),
  });
}

describe("OfferedTerminalPortsService", () => {
  let offered: OfferedTerminalPortsService;

  beforeEach(() => {
    vi.useFakeTimers();
    offered = new OfferedTerminalPortsService();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("closes every port still offered at once, and gives none of them after", () => {
    const first = fakePort();
    const second = fakePort();
    offered.offer("terminal-1", first);
    offered.offer("terminal-2", second);

    offered.closeAll();

    expect(first.close).toHaveBeenCalledTimes(1);
    expect(second.close).toHaveBeenCalledTimes(1);
    expect(offered.take("terminal-1")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never closes a port it gave, whatever comes after", () => {
    const port = fakePort();
    offered.offer("terminal-1", port);

    expect(offered.take("terminal-1")).toBe(port);
    offered.closeAll();
    vi.advanceTimersByTime(OFFERED_TERMINAL_PORT_TIMEOUT_MS);
    port.emit("close");

    expect(port.close).not.toHaveBeenCalled();
  });
});
