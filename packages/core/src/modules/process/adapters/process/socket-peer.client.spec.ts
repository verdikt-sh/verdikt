import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SocketPeerClient } from "@repo/core/modules/process/adapters/process/socket-peer.client";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CONNECTS = `require("node:net").connect(process.argv[1])`;

describe("SocketPeerClient", () => {
  let folder: string;
  let server: Server;
  let caller: ChildProcess | null;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "vk-peer-"));
    caller = null;
  });

  afterEach(async () => {
    caller?.kill("SIGKILL");
    server.close();
    await rm(folder, { recursive: true, force: true });
  });

  it("names the process at the other end of a Unix socket", async () => {
    const path = join(folder, "s.sock");
    const connected = Promise.withResolvers<number>();
    server = createServer((socket) => {
      const handle: unknown = Reflect.get(socket, "_handle");
      connected.resolve(Number(Reflect.get(Object(handle), "fd")));
    });
    await new Promise<void>((resolve) => {
      server.listen(path, resolve);
    });
    caller = spawn(process.execPath, ["-e", CONNECTS, path]);

    const peer = await new SocketPeerClient(hostPlatform()).read(
      await connected.promise,
    );

    expect(peer).toBe(caller.pid);
  });

  it("names nobody for what is no socket", async () => {
    server = createServer();
    await expect(
      new SocketPeerClient(hostPlatform()).read(-1),
    ).resolves.toBeNull();
  });
});
