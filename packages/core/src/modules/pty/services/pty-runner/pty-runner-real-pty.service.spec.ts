import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MessageChannel, type MessagePort } from "node:worker_threads";

import { postMessagePortMessage } from "@orpc/client/message-port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import type { ElectronHostConnection } from "@repo/sdk/electron-client";
import { openTerminal } from "@repo/sdk/terminal-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("PtyRunnerService on real terminals", () => {
  let host: MessagePort;
  let replies: { type: string; terminalId?: string }[];
  let logger: FakeLoggerAdapter;
  let served: Promise<void>;
  const pages: MessagePort[] = [];

  beforeEach(() => {
    const link = new MessageChannel();
    host = link.port1;
    const ownReplies: typeof replies = [];
    replies = ownReplies;
    host.on("message", (reply) => {
      ownReplies.push(reply);
    });
    logger = new FakeLoggerAdapter();
    served = new PtyRunnerService(
      new NodePtyAdapter(),
      new FakePtyScreenAdapter(),
      logger,
    ).serve(link.port2);
  });

  afterEach(async () => {
    for (const page of pages.splice(0)) {
      page.close();
    }
    host.close();
    await served;
  });

  function spawn(
    { terminalId, script }: { terminalId: string; script: string },
    port: MessagePort,
  ): void {
    postMessagePortMessage(
      host,
      {
        type: "spawn",
        requestId: `request-${terminalId}`,
        terminalId,
        withPort: true,
        spawn: {
          command: "/bin/sh",
          args: ["-c", script],
          cwd: "/",
          env: { PATH: "/usr/bin:/bin" },
          size: { cols: 80, rows: 24 },
          statusReports: false,
          lastScreen: true,
        },
      },
      [port],
    );
  }

  function open(terminalId: string, script: string): { page: MessagePort } {
    const { port1: page, port2 } = new MessageChannel();
    pages.push(page);
    spawn({ terminalId, script }, port2);
    return { page };
  }

  function exited(terminalId: string): Promise<void> {
    return vi.waitFor(() => {
      expect(replies).toContainEqual(
        expect.objectContaining({ type: "exited", terminalId }),
      );
    });
  }

  it("ignores a resize that comes after a hidden terminal's program ended, and serves the others", async () => {
    const { page } = open("ended", "read line; exit 0");
    const other = open("other", "read line; stty size");
    const output: unknown[] = [];
    other.page.on("message", (frame) => {
      output.push(frame);
    });
    postMessagePortMessage(page, { visible: false });
    postMessagePortMessage(page, "\r");
    await exited("ended");

    for (const terminalId of ["ended", "other"]) {
      postMessagePortMessage(host, {
        type: "resize",
        terminalId,
        size: { cols: 100, rows: 30 },
      });
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    postMessagePortMessage(other.page, "\r");

    await exited("other");
    expect(output.join("")).toContain("30 100");
    expect(logger.entries).toEqual([]);
  });

  it.each([
    { name: "70,000 characters", length: 70_000 },
    { name: "1,200,000 characters", length: 1_200_000 },
  ])(
    "gives the program a bracketed paste of $name whole, then what is typed after it",
    async ({ length }) => {
      const folder = await mkdtemp(join(tmpdir(), "verdikt-paste-"));
      const file = join(folder, "read");
      const line = "é😀 a line of a long log\n";
      const text = line.repeat(Math.ceil(length / line.length));
      const pasted = `\u001B[200~${text}\u001B[201~`;
      const typed = "then typed\r";
      const bytes = Buffer.byteLength(pasted + typed);
      const script = `stty raw -echo; printf ready; head -c ${String(bytes)} > '${file}'`;
      const output: string[] = [];
      const connection = {
        transfer: (
          { terminalId }: { terminalId: string },
          port: MessagePort,
        ) => {
          spawn({ terminalId, script }, port);
          return Promise.resolve();
        },
        client: { terminal: { open: () => Promise.resolve(null) } },
      } as unknown as ElectronHostConnection;
      const terminal = await openTerminal(connection, {
        program: "shell",
        cols: 80,
        rows: 24,
        cwd: null,
      });
      terminal.onOutput((chunk) => {
        output.push(chunk);
      });
      await vi.waitFor(() => {
        expect(output.join("")).toContain("ready");
      });

      terminal.input(pasted);
      terminal.input(typed);

      await new Promise((resolve) => {
        terminal.onExit(resolve);
      });
      const read = await readFile(file, "utf8");
      expect(read.length).toBe(pasted.length + typed.length);
      expect(read === pasted + typed).toBe(true);
      expect(logger.entries).toEqual([]);
      await rm(folder, { recursive: true });
    },
  );
});
