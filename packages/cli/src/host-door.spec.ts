import {
  link,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { HostDoor } from "@repo/cli/host-door";
import {
  COMMAND_FOLDER,
  COMMAND_PLACE_FILE,
  COMMAND_PROTOCOL,
  type CommandRequest,
} from "@repo/host/command/command-frames";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REQUEST: CommandRequest = {
  v: COMMAND_PROTOCOL,
  token: null,
  argv: ["task", "list"],
  cwd: "/here",
  pid: 1,
  width: null,
  tty: false,
  name: "verdikt",
  stdin: null,
};

async function refusingSocket(path: string): Promise<void> {
  const left = createServer();
  await new Promise<void>((resolve) => {
    left.listen(`${path}.first`, resolve);
  });
  await link(`${path}.first`, path);
  await new Promise((resolve) => {
    left.close(resolve);
  });
}

describe("HostDoor", () => {
  let home: string;
  let server: Server | null = null;

  beforeEach(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), "vk-door-")));
    await mkdir(join(home, COMMAND_FOLDER), { recursive: true });
    await writeFile(
      join(home, COMMAND_FOLDER, COMMAND_PLACE_FILE),
      JSON.stringify({
        v: COMMAND_PROTOCOL,
        socket: join(home, "a.sock"),
        token: "t".repeat(32),
        pid: process.pid,
      }),
    );
  });

  afterEach(async () => {
    server?.close();
    server = null;
    await rm(home, { recursive: true, force: true });
  });

  const call = () =>
    new HostDoor(home).call({
      request: REQUEST,
      signal: new AbortController().signal,
      heard: () => Promise.resolve(null),
    });

  it("tries again while the app refuses a connection for a moment", async () => {
    await refusingSocket(join(home, "a.sock"));
    const outcome = call();
    await pause(250);
    await rm(join(home, "a.sock"), { force: true });
    server = createServer((socket) => {
      socket.end(`${JSON.stringify({ kind: "exit", code: 0 })}\n`);
    }).listen(join(home, "a.sock"));

    await expect(outcome).resolves.toEqual({ kind: "ended" });
  });

  it("says at once that the app is closed when its socket is gone", async () => {
    const from = Date.now();
    await expect(call()).resolves.toEqual({ kind: "closed" });
    expect(Date.now() - from).toBeLessThan(1000);
  });
});
