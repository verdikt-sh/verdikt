import { homedir } from "node:os";
import { MessageChannel } from "node:worker_threads";

import { postMessagePortMessage } from "@orpc/client/message-port";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  TerminalGoneException,
  TerminalLimitReachedException,
} from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import { OFFERED_TERMINAL_PORT_TIMEOUT_MS } from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import { GONE_TERMINALS_REMEMBERED } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import type { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import {
  bootProcessService,
  type ProcessTestBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootScripts,
  type ScriptBed,
} from "@repo/core/test-utils/script-testing";
import {
  closeOf,
  framesOf,
  holdOpening,
  holdReap,
  pause,
  TERMINAL_SIZE as SIZE,
  terminalServiceOf,
} from "@repo/core/test-utils/terminal-testing";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const GRACE_MS = 150;
const LIMIT = 64;
const CLAUDE = { program: "agent", taskId: null, sessionId: null } as const;

function holdTime(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
}

async function leave(page: MessageChannel["port1"]): Promise<void> {
  const waiting = vi.getTimerCount();
  page.close();
  while (vi.getTimerCount() === waiting) {
    await eventLoopTurn();
  }
}

describe("TerminalService", () => {
  let bed: ProcessTestBed;
  let scripts: ScriptBed;
  let terminals: TerminalService;
  let terminalCount = 0;

  beforeAll(async () => {
    scripts = await bootScripts();
  });

  afterAll(async () => {
    await scripts.module.close();
  });

  beforeEach(async () => {
    bed = await bootProcessService({
      saved: null,
      prepare: () => {},
      shellReads: null,
    });
    terminals = terminalServiceOf(bed, {
      scripts: scripts.service,
      sessions: scripts.module.get(SessionService),
      tasks: scripts.module.get(TaskService),
      flows: scripts.module.get(FlowService, { strict: false }),
      preferences: scripts.module.get(PreferenceService),
      graceMs: GRACE_MS,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await bed.service.stopAll();
    await bed.module.close();
  });

  function offer(): {
    terminalId: string;
    page: MessageChannel["port1"];
    host: MessageChannel["port2"];
  } {
    terminalCount += 1;
    const terminalId = `terminal-${String(terminalCount)}`;
    const { port1, port2 } = new MessageChannel();
    terminals.offerTerminalPort(terminalId, port2);
    return { terminalId, page: port1, host: port2 };
  }

  function open(terminalId: string, cwd: string | null = "/work") {
    return terminals.open({ terminalId, ...CLAUDE, ...SIZE, cwd });
  }

  function attachAgain(terminalId: string): {
    attach: () => void;
    frames: unknown[];
    closed: () => boolean;
  } {
    const again = new MessageChannel();
    const frames = framesOf(again.port1);
    const side = closeOf(again.port1);
    terminals.offerTerminalPort(terminalId, again.port2);
    return {
      attach: () => terminals.attach({ terminalId }),
      frames,
      closed: () => side.closed,
    };
  }

  async function openUpTo(
    count: number,
  ): Promise<{ terminalId: string; page: MessageChannel["port1"] }[]> {
    const opened = [];
    for (let index = 0; index < count; index += 1) {
      const offered = offer();
      await open(offered.terminalId);
      opened.push(offered);
    }
    return opened;
  }

  async function openFull(): Promise<{
    terminalId: string;
    page: MessageChannel["port1"];
  }> {
    const [first] = await openUpTo(LIMIT);
    if (first === undefined) {
      throw new Error("no terminal opened");
    }
    return first;
  }

  function oneMore(): { opening: Promise<void>; closed: () => boolean } {
    const { terminalId, page } = offer();
    const side = closeOf(page);
    return { opening: open(terminalId), closed: () => side.closed };
  }

  it("refuses to open a terminal whose port never came", async () => {
    await expect(open("terminal-without-port")).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
    expect(bed.ptys.spawned).toEqual([]);
  });

  it("starts the program on its terminal port, owned by the terminal", async () => {
    const { terminalId, page } = offer();

    await open(terminalId);
    postMessagePortMessage(page, "hello\r");

    expect(bed.ptys.spawned[0]?.input).toMatchObject({
      command: "claude",
      args: [],
      cwd: "/work",
      size: SIZE,
    });
    expect(bed.registry.state?.processes).toMatchObject([
      { owner: { kind: "terminal", id: terminalId } },
    ]);
    await vi.waitFor(() => {
      expect(bed.ptys.spawned[0]?.written).toEqual(["hello\r"]);
    });
    page.close();
  });

  it("starts the program in the user's home when no folder is given", async () => {
    const { terminalId } = offer();

    await open(terminalId, null);

    expect(bed.ptys.spawned[0]?.input.cwd).toBe(homedir());
  });

  it("uses an offered port once", async () => {
    const { terminalId } = offer();
    await open(terminalId);

    await expect(open(terminalId)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("refuses to open a terminal that is still open, closes the new port, and keeps the running one", async () => {
    const { terminalId, page } = offer();
    await open(terminalId);
    const again = new MessageChannel();
    const againSide = closeOf(again.port1);
    terminals.offerTerminalPort(terminalId, again.port2);

    await expect(open(terminalId)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );

    expect(bed.ptys.spawned).toHaveLength(1);
    await vi.waitFor(() => {
      expect(againSide.closed).toBe(true);
    });
    postMessagePortMessage(page, "still mine\r");
    await vi.waitFor(() => {
      expect(bed.ptys.spawned[0]?.written).toEqual(["still mine\r"]);
    });
    await terminals.close({ terminalId });
    expect(bed.ptys.spawned[0]?.disposed).toBe(true);
    page.close();
  });

  it("refuses to open a terminal that is still opening, and closes the new port", async () => {
    const { terminalId, page } = offer();
    const opening = open(terminalId);
    const again = new MessageChannel();
    const againSide = closeOf(again.port1);
    terminals.offerTerminalPort(terminalId, again.port2);

    await expect(open(terminalId)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
    await opening;

    expect(bed.ptys.spawned).toHaveLength(1);
    await vi.waitFor(() => {
      expect(againSide.closed).toBe(true);
    });
    terminals.resize({ terminalId, cols: 100, rows: 30 });
    expect(bed.ptys.spawned[0]?.size).toEqual({ cols: 100, rows: 30 });
    page.close();
  });

  it("opens a terminal again after its first opening failed", async () => {
    const { terminalId } = offer();
    bed.ptys.spawnFailure = "posix_spawnp failed";
    await expect(open(terminalId)).rejects.toThrow("posix_spawnp failed");
    bed.ptys.spawnFailure = null;
    const again = new MessageChannel();
    terminals.offerTerminalPort(terminalId, again.port2);

    await open(terminalId);

    expect(bed.ptys.spawned).toHaveLength(1);
    again.port1.close();
  });

  it("drops a port the page closes before opening it", async () => {
    const { terminalId, page, host } = offer();
    const hostSide = closeOf(host);

    page.close();
    await vi.waitFor(() => {
      expect(hostSide.closed).toBe(true);
    });

    await expect(open(terminalId)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
    expect(bed.ptys.spawned).toEqual([]);
  });

  it("closes a port that is never opened, after a while", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { terminalId, page } = offer();
    const pageSide = closeOf(page);

    vi.advanceTimersByTime(OFFERED_TERMINAL_PORT_TIMEOUT_MS);
    vi.useRealTimers();

    await expect(open(terminalId)).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
    await vi.waitFor(() => {
      expect(pageSide.closed).toBe(true);
    });
  });

  it("keeps an opened port past the time an unopened one is dropped", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { terminalId, page } = offer();
    vi.useRealTimers();
    await open(terminalId);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    vi.advanceTimersByTime(OFFERED_TERMINAL_PORT_TIMEOUT_MS);
    vi.useRealTimers();
    postMessagePortMessage(page, "still here\r");

    await vi.waitFor(() => {
      expect(bed.ptys.spawned[0]?.written).toEqual(["still here\r"]);
    });
    page.close();
  });

  it("closes the port it replaces when the same terminal is offered twice", async () => {
    const first = offer();
    const firstSide = closeOf(first.page);
    const { port2 } = new MessageChannel();

    terminals.offerTerminalPort(first.terminalId, port2);

    await vi.waitFor(() => {
      expect(firstSide.closed).toBe(true);
    });
    port2.close();
  });

  it("opens on the new port once the port it replaced is gone", async () => {
    const first = offer();
    const firstSide = closeOf(first.page);
    const { port1, port2 } = new MessageChannel();
    terminals.offerTerminalPort(first.terminalId, port2);
    await vi.waitFor(() => {
      expect(firstSide.closed).toBe(true);
    });

    await open(first.terminalId);
    postMessagePortMessage(port1, "second\r");

    await vi.waitFor(() => {
      expect(bed.ptys.spawned[0]?.written).toEqual(["second\r"]);
    });
    port1.close();
  });

  it("resizes an open terminal, and refuses an unknown one", async () => {
    const { terminalId } = offer();
    await open(terminalId);

    terminals.resize({ terminalId, cols: 120, rows: 40 });

    expect(bed.ptys.spawned[0]?.size).toEqual({ cols: 120, rows: 40 });
    expect(() => {
      terminals.resize({ terminalId: "unknown", ...SIZE });
    }).toThrow(ArgumentInvalidException);
  });

  it("reaps the program on close, and forgets the terminal", async () => {
    const { terminalId } = offer();
    await open(terminalId);

    await terminals.close({ terminalId });

    expect(bed.registry.state?.processes).toEqual([]);
    expect(bed.ptys.spawned[0]?.disposed).toBe(true);
    expect(() => {
      terminals.resize({ terminalId, ...SIZE });
    }).toThrow(ArgumentInvalidException);
    await expect(terminals.close({ terminalId })).resolves.toBeUndefined();
  });

  it("disposes and forgets the terminal even when reaping fails", async () => {
    const { terminalId } = offer();
    await open(terminalId);
    vi.spyOn(bed.service, "reap").mockRejectedValueOnce(
      new Error("reap failed"),
    );

    await expect(terminals.close({ terminalId })).rejects.toThrow(
      "reap failed",
    );

    expect(bed.ptys.spawned[0]?.disposed).toBe(true);
    expect(() => {
      terminals.resize({ terminalId, ...SIZE });
    }).toThrow(ArgumentInvalidException);
  });

  it("reaps a terminal once when it is closed twice at the same time", async () => {
    const { terminalId } = offer();
    await open(terminalId);

    await expect(
      Promise.all([
        terminals.close({ terminalId }),
        terminals.close({ terminalId }),
      ]),
    ).resolves.toEqual([undefined, undefined]);

    expect(bed.registry.state?.processes).toEqual([]);
    expect(bed.ptys.spawned[0]?.disposed).toBe(true);
  });

  it("warns, without what the program printed, when its end cannot be confirmed", async () => {
    const { terminalId } = offer();
    await open(terminalId);
    const [record] = bed.registry.state?.processes ?? [];
    if (record === undefined) {
      throw new Error("the terminal's program was not recorded");
    }
    const { pid, startedAtSeconds } = record.tree.root;
    bed.port.addRow({ pid, startedAtSeconds });
    bed.port.unkillable.add(pid);

    await terminals.close({ terminalId });

    expect(bed.logger.entries).toContainEqual({
      level: "warn",
      message: "terminal program could not be confirmed gone",
      fields: { context: "terminal", terminalId },
    });
    bed.port.unkillable.delete(pid);
    bed.port.remove(pid);
  });

  it("forgets a terminal whose program exited", async () => {
    const { terminalId } = offer();
    await open(terminalId);

    bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });

    await vi.waitFor(() => {
      expect(() => {
        terminals.resize({ terminalId, ...SIZE });
      }).toThrow(ArgumentInvalidException);
    });
  });

  it("keeps a terminal opened again under the same id when the first program ends", async () => {
    const { terminalId } = offer();
    await open(terminalId);
    await terminals.close({ terminalId });
    const again = new MessageChannel();
    terminals.offerTerminalPort(terminalId, again.port2);
    await open(terminalId);

    bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
    await bed.ptys.spawned[0]?.exited;
    await new Promise((resolve) => setImmediate(resolve));

    terminals.resize({ terminalId, cols: 90, rows: 30 });
    expect(bed.ptys.spawned[1]?.size).toEqual({ cols: 90, rows: 30 });
    again.port1.close();
  });

  it("reaps every terminal on closeAll, and drops the ports never opened", async () => {
    const first = offer();
    const second = offer();
    const unopened = offer();
    let unopenedClosed = false;
    unopened.page.on("close", () => {
      unopenedClosed = true;
    });
    await open(first.terminalId);
    await open(second.terminalId);

    await terminals.closeAll();

    expect(bed.registry.state?.processes).toEqual([]);
    expect(bed.ptys.spawned.every((pty) => pty.disposed)).toBe(true);
    await expect(open(unopened.terminalId)).rejects.toThrow(
      "no port was offered for the terminal",
    );
    await vi.waitFor(() => {
      expect(unopenedClosed).toBe(true);
    });
  });

  it("closes every terminal once the page is gone", async () => {
    const { terminalId } = offer();
    await open(terminalId);

    terminals.pageGone();

    await vi.waitFor(() => {
      expect(bed.registry.state?.processes).toEqual([]);
    });
    expect(bed.logger.entries).toContainEqual({
      level: "info",
      message:
        "page gone, closing every terminal but those of running flow steps",
      fields: { context: "terminal" },
    });
  });

  it("logs the terminals it could not close once the page is gone", async () => {
    const { terminalId } = offer();
    await open(terminalId);
    vi.spyOn(bed.service, "reap").mockRejectedValueOnce(
      new Error("reap failed"),
    );

    terminals.pageGone();

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual({
        level: "error",
        message: "terminals could not all be closed",
        fields: { context: "terminal", err: expect.any(Error) },
      });
    });
  });

  it("closes the port, and records or signals nothing, when the pty cannot be made", async () => {
    const { terminalId, page } = offer();
    const pageSide = closeOf(page);
    bed.ptys.spawnFailure = "posix_spawnp failed";

    await expect(open(terminalId)).rejects.toThrow("posix_spawnp failed");

    expect(bed.registry.state?.processes ?? []).toEqual([]);
    expect(bed.watchdog.lastTrees ?? []).toEqual([]);
    expect(bed.port.signals).toEqual([]);
    await vi.waitFor(() => {
      expect(pageSide.closed).toBe(true);
    });
  });

  it("closes the port when the program cannot start", async () => {
    const { terminalId, page } = offer();
    let closed = false;
    page.on("close", () => {
      closed = true;
    });
    bed.port.tableFailure = "no table";

    await expect(open(terminalId)).rejects.toThrow("cannot be read");

    await vi.waitFor(() => {
      expect(closed).toBe(true);
    });
    bed.port.tableFailure = null;
  });

  describe("when the page's port closes", () => {
    it("keeps the program for the grace period, and gives it to a new port that attaches", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      holdTime();
      await leave(page);
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
      const again = new MessageChannel();
      const frames = framesOf(again.port1);
      terminals.offerTerminalPort(terminalId, again.port2);

      expect(terminals.attach({ terminalId })).toBeUndefined();
      await vi.advanceTimersByTimeAsync(GRACE_MS * 2);

      expect(bed.registry.state?.processes).toHaveLength(1);
      expect(bed.ptys.spawned[0]?.disposed).toBe(false);
      await vi.waitFor(() => {
        expect(frames[0]).toEqual({ snapshot: expect.any(String) });
      });
      postMessagePortMessage(again.port1, "back\r");
      await vi.waitFor(() => {
        expect(bed.ptys.spawned[0]?.written).toEqual(["back\r"]);
      });
      again.port1.close();
    });

    it("reaps the program once no port attached within the grace period", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      await pause(GRACE_MS * 2);
      expect(bed.registry.state?.processes).toHaveLength(1);

      page.close();

      await vi.waitFor(() => {
        expect(bed.registry.state?.processes).toEqual([]);
      });
      expect(bed.ptys.spawned[0]?.disposed).toBe(true);
      expect(() => {
        terminals.resize({ terminalId, ...SIZE });
      }).toThrow(ArgumentInvalidException);
    });

    it("starts the grace period again each time the attached port closes", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      holdTime();
      await leave(page);
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
      const again = new MessageChannel();
      terminals.offerTerminalPort(terminalId, again.port2);
      terminals.attach({ terminalId });

      await leave(again.port1);
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1);

      expect(bed.registry.state?.processes).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => {
        expect(bed.registry.state?.processes).toEqual([]);
      });
    });

    it("refuses an attach with no port offered, or to a terminal that is not open, and closes the port", async () => {
      expect(() =>
        terminals.attach({ terminalId: "terminal-without-port" }),
      ).toThrow(ArgumentInvalidException);
      const { terminalId, page } = offer();
      const pageSide = closeOf(page);

      expect(() => terminals.attach({ terminalId })).toThrow(
        ArgumentInvalidException,
      );

      await vi.waitFor(() => {
        expect(pageSide.closed).toBe(true);
      });
    });

    it("reaps a detached terminal at once on closeAll, when the page goes after its ports closed", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      const reap = vi.spyOn(bed.service, "reap");
      page.close();
      await pause(GRACE_MS / 3);

      await terminals.closeAll();

      expect(bed.registry.state?.processes).toEqual([]);
      await pause(GRACE_MS * 2);
      expect(reap).toHaveBeenCalledTimes(1);
      expect(() => {
        terminals.resize({ terminalId, ...SIZE });
      }).toThrow(ArgumentInvalidException);
    });

    it("reaps every terminal once on closeAll, when the page goes before its ports close", async () => {
      const first = offer();
      const second = offer();
      await open(first.terminalId);
      await open(second.terminalId);
      const reap = vi.spyOn(bed.service, "reap");

      const closing = terminals.closeAll();
      first.page.close();
      second.page.close();
      await closing;
      await pause(GRACE_MS * 2);

      expect(bed.registry.state?.processes).toEqual([]);
      expect(reap).toHaveBeenCalledTimes(2);
    });

    it("reaps a terminal whose port closed while it opened, once it is open, though its grace period ended meanwhile", async () => {
      const { terminalId, page } = offer();
      const { started, arrive } = holdOpening(bed.ptyService);
      const opening = open(terminalId);
      await started;

      page.close();
      await pause(GRACE_MS * 2);
      expect(bed.registry.state?.processes).toHaveLength(1);
      arrive();
      await opening;

      await vi.waitFor(() => {
        expect(bed.registry.state?.processes).toEqual([]);
      });
      expect(bed.ptys.spawned[0]?.disposed).toBe(true);
    });

    it.each([
      ["closeAll", (service: TerminalService) => service.closeAll()],
      [
        "close",
        (service: TerminalService, terminalId: string) =>
          service.close({ terminalId }),
      ],
    ])(
      "reaps a terminal %s met while it opened, once it is open",
      async (_call, close) => {
        const { terminalId } = offer();
        const { started, arrive } = holdOpening(bed.ptyService);
        const opening = open(terminalId);
        await started;

        const closing = close(terminals, terminalId);
        await pause(GRACE_MS / 3);
        expect(bed.registry.state?.processes).toHaveLength(1);
        arrive();
        await Promise.all([opening, closing]);

        await vi.waitFor(() => {
          expect(bed.registry.state?.processes).toEqual([]);
        });
        expect(bed.ptys.spawned[0]?.disposed).toBe(true);
      },
    );

    it("refuses to attach a terminal still opening, and closes the port", async () => {
      const { terminalId } = offer();
      const { started, arrive } = holdOpening(bed.ptyService);
      const opening = open(terminalId);
      await started;
      const again = attachAgain(terminalId);

      expect(again.attach).toThrow(ArgumentInvalidException);

      await vi.waitFor(() => {
        expect(again.closed()).toBe(true);
      });
      arrive();
      await opening;
    });

    it("refuses an attach as gone once its close began, closes the port, and joins a second close to the first", async () => {
      const { terminalId } = offer();
      await open(terminalId);
      const { reap, release } = holdReap(bed.service);
      const first = terminals.close({ terminalId });
      const again = attachAgain(terminalId);

      expect(again.attach).toThrow(TerminalGoneException);
      const second = terminals.close({ terminalId });
      expect(second).toBe(first);
      release();
      await first;

      expect(reap).toHaveBeenCalledTimes(1);
      expect(bed.registry.state?.processes).toEqual([]);
      await vi.waitFor(() => {
        expect(again.closed()).toBe(true);
      });
    });

    it("reaps a detached terminal once when closeAll comes while its grace period is reaping it", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      const { reap, release } = holdReap(bed.service);
      page.close();
      await vi.waitFor(() => {
        expect(reap).toHaveBeenCalledTimes(1);
      });

      const closing = terminals.closeAll();
      release();
      await closing;

      expect(reap).toHaveBeenCalledTimes(1);
      expect(bed.registry.state?.processes).toEqual([]);
    });

    it("gives no grace period to a terminal whose port closes while it closes", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      const { reap, release } = holdReap(bed.service);
      const closing = terminals.close({ terminalId });

      page.close();
      await pause(GRACE_MS * 2);
      release();
      await closing;

      expect(reap).toHaveBeenCalledTimes(1);
      expect(bed.logger.entries).not.toContainEqual(
        expect.objectContaining({
          message: "detached terminal reaped after its grace period",
        }),
      );
    });

    it("logs a detached terminal its grace period could not reap", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      vi.spyOn(bed.service, "reap").mockRejectedValueOnce(
        new Error("reap failed"),
      );

      page.close();

      await vi.waitFor(() => {
        expect(bed.logger.entries).toContainEqual({
          level: "error",
          message: "terminal could not be reaped",
          fields: { context: "terminal", terminalId, err: expect.any(Error) },
        });
      });
    });

    it("keeps a program that exited while away for one attach within the grace period: its final screen, its exit, then the port closes", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      holdTime();
      await leave(page);
      bed.ptys.spawned[0]?.exit({ code: 3, signal: null, error: null });
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
      const again = attachAgain(terminalId);

      expect(again.attach()).toBeUndefined();

      await vi.waitFor(() => {
        expect(again.closed()).toBe(true);
      });
      expect(again.frames).toEqual([
        { snapshot: expect.any(String) },
        { exit: { code: 3, signal: null } },
      ]);
      expect(attachAgain(terminalId).attach).toThrow(TerminalGoneException);
    });

    it("forgets a program that exited while away once its grace period ends, and refuses a later attach as gone", async () => {
      const { terminalId, page } = offer();
      await open(terminalId);
      page.close();
      await pause(GRACE_MS / 3);
      bed.ptys.spawned[0]?.exit({ code: 3, signal: null, error: null });

      await vi.waitFor(() => {
        expect(bed.ptys.spawned[0]?.disposed).toBe(true);
      });

      const again = attachAgain(terminalId);
      expect(again.attach).toThrow(TerminalGoneException);
      await vi.waitFor(() => {
        expect(again.closed()).toBe(true);
      });
    });

    it("refuses an attach to a closed terminal as gone, and to an unknown one as invalid", async () => {
      const { terminalId } = offer();
      await open(terminalId);
      await terminals.close({ terminalId });

      expect(attachAgain(terminalId).attach).toThrow(TerminalGoneException);
      expect(attachAgain("terminal-never-opened").attach).toThrow(
        ArgumentInvalidException,
      );
    });

    it("remembers only the last terminals gone", async () => {
      const gone: string[] = [];
      for (let index = 0; index <= GONE_TERMINALS_REMEMBERED; index += 1) {
        const { terminalId } = offer();
        await open(terminalId);
        await terminals.close({ terminalId });
        gone.push(terminalId);
      }
      const [oldest = "", second = ""] = gone;

      expect(attachAgain(oldest).attach).toThrow(ArgumentInvalidException);
      expect(attachAgain(second).attach).toThrow(TerminalGoneException);
    });
  });

  describe("at the limit of 64 open terminals", () => {
    it("refuses one more terminal with a known code, closes its port, and starts nothing", async () => {
      await openUpTo(LIMIT);
      const over = oneMore();

      await expect(over.opening).rejects.toBeInstanceOf(
        TerminalLimitReachedException,
      );

      expect(bed.ptys.spawned).toHaveLength(LIMIT);
      await vi.waitFor(() => {
        expect(over.closed()).toBe(true);
      });
    });

    it("refuses exactly one of 65 terminals opened at the same time", async () => {
      const offered = Array.from({ length: LIMIT + 1 }, () => offer());

      const results = await Promise.allSettled(
        offered.map(({ terminalId }) => open(terminalId)),
      );

      const refused = results.filter(
        (result) =>
          result.status === "rejected" &&
          result.reason instanceof TerminalLimitReachedException,
      );
      expect(refused).toHaveLength(1);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(LIMIT);
      expect(bed.ptys.spawned).toHaveLength(LIMIT);
    });

    it("refuses a terminal already open as invalid, before the limit", async () => {
      const first = await openFull();
      terminals.offerTerminalPort(first.terminalId, new MessageChannel().port2);

      await expect(open(first.terminalId)).rejects.toBeInstanceOf(
        ArgumentInvalidException,
      );
    });

    it("frees the place of a terminal whose program could not start", async () => {
      await openUpTo(LIMIT - 1);
      bed.ptys.spawnFailure = "posix_spawnp failed";
      await expect(oneMore().opening).rejects.toThrow("posix_spawnp failed");
      bed.ptys.spawnFailure = null;

      await expect(oneMore().opening).resolves.toBeUndefined();
      expect(bed.ptys.spawned).toHaveLength(LIMIT);
    });

    it("counts a detached terminal, and frees its place once it is closed", async () => {
      const first = await openFull();
      holdTime();
      await leave(first.page);
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1);

      await expect(oneMore().opening).rejects.toBeInstanceOf(
        TerminalLimitReachedException,
      );
      await terminals.close({ terminalId: first.terminalId });

      await expect(oneMore().opening).resolves.toBeUndefined();
      expect(bed.ptys.spawned).toHaveLength(LIMIT + 1);
    });

    it("frees the place of a detached terminal once its grace period reaped it", async () => {
      const first = await openFull();
      first.page.close();

      await vi.waitFor(() => {
        expect(bed.ptys.spawned[0]?.disposed).toBe(true);
      });

      await expect(oneMore().opening).resolves.toBeUndefined();
    });

    it("counts a terminal whose program ended while detached until its grace period ends", async () => {
      const first = await openFull();
      holdTime();
      await leave(first.page);
      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
      await bed.ptys.spawned[0]?.exited;
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1);

      await expect(oneMore().opening).rejects.toBeInstanceOf(
        TerminalLimitReachedException,
      );
      await vi.waitFor(() => {
        expect(bed.ptys.spawned[0]?.disposed).toBe(true);
      });

      await expect(oneMore().opening).resolves.toBeUndefined();
    });

    it("frees the place of a terminal whose program exited", async () => {
      await openUpTo(LIMIT);

      bed.ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
      await bed.ptys.spawned[0]?.exited;
      await new Promise((resolve) => setImmediate(resolve));

      await expect(oneMore().opening).resolves.toBeUndefined();
    });

    it("counts a terminal still opening", async () => {
      await openUpTo(LIMIT - 1);
      const { started, arrive } = holdOpening(bed.ptyService);
      const last = open(offer().terminalId);
      await started;

      await expect(oneMore().opening).rejects.toBeInstanceOf(
        TerminalLimitReachedException,
      );
      arrive();
      await last;
    });

    it("closing a terminal still opening frees its place once it arrived and was reaped", async () => {
      await openUpTo(LIMIT - 1);
      const { started, arrive } = holdOpening(bed.ptyService);
      const { terminalId } = offer();
      const last = open(terminalId);
      await started;
      let closed = false;
      const closing = terminals.close({ terminalId }).then(() => {
        closed = true;
        return closed;
      });

      await pause(GRACE_MS / 3);
      expect(closed).toBe(false);
      arrive();
      await Promise.all([last, closing]);

      expect(bed.ptys.spawned[LIMIT - 1]?.disposed).toBe(true);
      await expect(oneMore().opening).resolves.toBeUndefined();
    });

    it("closing a terminal whose program could not start resolves once the start failed", async () => {
      const { terminalId } = offer();
      bed.ptys.spawnFailure = "posix_spawnp failed";
      const opening = open(terminalId);
      const closing = terminals.close({ terminalId });

      await expect(opening).rejects.toThrow("posix_spawnp failed");
      await expect(closing).resolves.toBeUndefined();
    });

    it("counts a terminal while it closes, and frees its place once the close is done", async () => {
      const first = await openFull();
      const { release } = holdReap(bed.service);
      const closing = terminals.close({ terminalId: first.terminalId });

      await expect(oneMore().opening).rejects.toBeInstanceOf(
        TerminalLimitReachedException,
      );
      release();
      await closing;

      await expect(oneMore().opening).resolves.toBeUndefined();
    });
  });
});
