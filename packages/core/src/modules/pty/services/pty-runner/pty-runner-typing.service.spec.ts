import { MessageChannel, type MessagePort } from "node:worker_threads";

import { postMessagePortMessage } from "@orpc/client/message-port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ON = "\u001B[?2004h";
const FRAME = "\u001B[200~hello\nworld\u001B[201~";

describe("PtyRunnerService typing into a pty", () => {
  const ports: MessagePort[] = [];

  afterEach(() => {
    for (const port of ports.splice(0)) {
      port.close();
    }
  });

  function pagePort(): MessagePort {
    const page = new MessageChannel();
    ports.push(page.port1);
    return page.port2;
  }

  function running(ptys: FakePtyAdapter) {
    return new PtyRunnerService(
      ptys,
      new FakePtyScreenAdapter(),
      new FakeLoggerAdapter(),
    ).run({
      terminalId: "terminal-1",
      terminalPort: pagePort(),
      onPortClosed: () => {},
      command: "claude",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
    });
  }

  it("writes one bracketed frame once the program asked for bracketed paste", async () => {
    const ptys = new FakePtyAdapter();
    const spawned = running(ptys);
    ptys.spawned[0]?.emit(ON);

    await expect(
      spawned.type({ kind: "message", text: "hello\r\nworld" }),
    ).resolves.toBe("typed");

    expect(ptys.spawned[0]?.written).toEqual([FRAME, "\r"]);
  });

  it("refuses before the program asked for it, and writes nothing", async () => {
    const ptys = new FakePtyAdapter();
    const spawned = running(ptys);

    await expect(
      spawned.type({ kind: "message", text: "hello" }),
    ).resolves.toBe("not-ready");

    expect(ptys.spawned[0]?.written).toEqual([]);
  });

  it("types nothing between two frames of a paste of the page, and types once it ended", async () => {
    const ptys = new FakePtyAdapter();
    const spawned = running(ptys);
    const [pty] = ptys.spawned;
    const [page] = ports;
    if (pty === undefined || page === undefined) {
      throw new Error("no pty was spawned with a page");
    }
    pty.emit(ON);
    const frames = ["\u001B[200~first half\n", "second half\n\u001B[201~"];
    const [opening = "", closing = ""] = frames;

    postMessagePortMessage(page, opening);
    await vi.waitFor(() => {
      expect(pty.written).toEqual([opening]);
    });
    await expect(
      spawned.type({ kind: "message", text: "hello" }),
    ).resolves.toBe("not-ready");
    await expect(spawned.type({ kind: "keys", keys: ["Enter"] })).resolves.toBe(
      "not-ready",
    );
    postMessagePortMessage(page, closing);
    await vi.waitFor(() => {
      expect(pty.written).toEqual(frames);
    });

    await expect(
      spawned.type({ kind: "message", text: "hello\nworld" }),
    ).resolves.toBe("typed");
    expect(pty.written).toEqual([...frames, FRAME, "\r"]);
  });

  it("answers gone once the program exited", async () => {
    const ptys = new FakePtyAdapter();
    const spawned = running(ptys);
    ptys.spawned[0]?.emit(ON);
    ptys.spawned[0]?.exit({ code: 0, signal: null, error: null });
    await spawned.exited;

    await expect(
      spawned.type({ kind: "message", text: "hello" }),
    ).resolves.toBe("gone");
  });

  it("answers gone once the pty was disposed", async () => {
    const ptys = new FakePtyAdapter();
    const spawned = running(ptys);
    ptys.spawned[0]?.emit(ON);
    spawned.dispose();

    await expect(
      spawned.type({ kind: "message", text: "hello" }),
    ).resolves.toBe("gone");
  });

  describe("over the host's channel", () => {
    let host: MessagePort;
    let replies: unknown[];
    let logger: FakeLoggerAdapter;
    let ptys: FakePtyAdapter;

    beforeEach(() => {
      const link = new MessageChannel();
      host = link.port1;
      ports.push(host);
      const ownReplies: unknown[] = [];
      replies = ownReplies;
      host.on("message", (reply: unknown) => {
        ownReplies.push(reply);
      });
      logger = new FakeLoggerAdapter();
      ptys = new FakePtyAdapter();
      void new PtyRunnerService(ptys, new FakePtyScreenAdapter(), logger).serve(
        link.port2,
      );
    });

    async function spawned(): Promise<void> {
      postMessagePortMessage(
        host,
        {
          type: "spawn",
          requestId: "spawn-1",
          terminalId: "terminal-1",
          withPort: true,
          spawn: {
            command: "claude",
            args: [],
            cwd: "/",
            env: {},
            size: { cols: 80, rows: 24 },
            statusReports: false,
            lastScreen: false,
          },
        },
        [pagePort()],
      );
      await vi.waitFor(() => {
        expect(replies).toHaveLength(1);
      });
    }

    it("answers a message with its outcome and the same request id", async () => {
      await spawned();
      ptys.spawned[0]?.emit(ON);

      postMessagePortMessage(host, {
        type: "type",
        requestId: "type-1",
        terminalId: "terminal-1",
        typing: { kind: "message", text: "hello\nworld" },
      });

      await vi.waitFor(() => {
        expect(replies).toContainEqual({
          type: "typed",
          requestId: "type-1",
          outcome: "typed",
        });
      });
      expect(ptys.spawned[0]?.written).toEqual([FRAME, "\r"]);
    });

    it("answers gone and logs when writing the frame throws", async () => {
      await spawned();
      const pty = ptys.spawned[0];
      pty?.emit(ON);
      if (pty !== undefined) {
        vi.spyOn(pty, "write").mockImplementation(() => {
          throw new Error("EIO");
        });
      }

      postMessagePortMessage(host, {
        type: "type",
        requestId: "type-1",
        terminalId: "terminal-1",
        typing: { kind: "message", text: "hello" },
      });

      await vi.waitFor(() => {
        expect(replies).toContainEqual({
          type: "typed",
          requestId: "type-1",
          outcome: "gone",
        });
      });
      expect(logger.entries).toContainEqual(
        expect.objectContaining({ message: "typing into the pty failed" }),
      );
    });

    it("answers gone for a terminal it does not run", async () => {
      postMessagePortMessage(host, {
        type: "type",
        requestId: "type-1",
        terminalId: "terminal-unknown",
        typing: { kind: "message", text: "hello" },
      });

      await vi.waitFor(() => {
        expect(replies).toEqual([
          { type: "typed", requestId: "type-1", outcome: "gone" },
        ]);
      });
    });

    it("refuses a typing message without its text", async () => {
      await spawned();

      postMessagePortMessage(host, {
        type: "type",
        requestId: "type-1",
        terminalId: "terminal-1",
      });

      await vi.waitFor(() => {
        expect(logger.entries).toContainEqual(
          expect.objectContaining({ message: "pty process message refused" }),
        );
      });
      expect(replies).toHaveLength(1);
    });
  });
});
