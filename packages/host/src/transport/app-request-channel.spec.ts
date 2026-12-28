import {
  type AppRequestMessage,
  HOST_APP_REQUEST,
} from "@repo/host/host-protocol";
import { AppRequestChannel } from "@repo/host/transport/app-request-channel";
import { beforeEach, describe, expect, it } from "vitest";

describe("AppRequestChannel", () => {
  let sent: AppRequestMessage[];
  let channel: AppRequestChannel;

  beforeEach(() => {
    sent = [];
    let ids = 0;
    channel = new AppRequestChannel({
      send: (message) => {
        sent.push(message);
      },
      newRequestId: () => {
        ids += 1;
        return `request-${String(ids)}`;
      },
    });
  });

  it("gives each question the answer that names it", async () => {
    const move = channel.ask({ kind: "move" });
    const quit = channel.ask({ kind: "quit" });
    channel.answered("request-2", "done");
    channel.answered("request-1", "not-needed");
    channel.answered("request-9", "failed");

    await expect(Promise.all([move, quit])).resolves.toEqual([
      "not-needed",
      "done",
    ]);
    expect(sent[0]).toEqual({
      type: HOST_APP_REQUEST,
      requestId: "request-1",
      request: { kind: "move" },
    });
  });

  it("fails what waits, and what comes after, once the app is gone", async () => {
    const quit = channel.ask({ kind: "quit" });
    channel.parentLost();

    await expect(quit).resolves.toBe("failed");
    await expect(channel.ask({ kind: "quit" })).resolves.toBe("failed");
    expect(sent).toHaveLength(1);
  });
});
