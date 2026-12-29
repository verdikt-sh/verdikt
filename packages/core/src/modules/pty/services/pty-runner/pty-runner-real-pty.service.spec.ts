import { MessageChannel, type MessagePort } from "node:worker_threads";

import { postMessagePortMessage } from "@orpc/client/message-port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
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

  function open(terminalId: string, script: string): { page: MessagePort } {
    const { port1: page, port2 } = new MessageChannel();
    pages.push(page);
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
      [port2],
    );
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
});
