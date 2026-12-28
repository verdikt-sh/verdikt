import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";
import type { CommandDoor } from "@repo/host/command/command-door";
import {
  type CommandFrame,
  type CommandPlaceFile,
  type CommandRequest,
  LineSplitter,
  readFrame,
  readPlaceFile,
} from "@repo/host/command/command-frames";
import {
  AGENT_SHELL_REFUSAL,
  CommandSocket,
  UNKNOWN_CALLER_REFUSAL,
} from "@repo/host/transport/command-socket";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOST_PID = 1000;
const PERSON_PID = 2000;
const AGENT_PID = 4242;

function row(pid: number, ppid: number): ProcessSnapshot["rows"][number] {
  return { pid, ppid, pgid: ppid, startedAtSeconds: 1, isZombie: false };
}

const PERSON: ProcessSnapshot = { rows: [row(PERSON_PID, 1)], owned: [] };
const AGENT_AND_PERSON: ProcessSnapshot = {
  rows: [...PERSON.rows, row(HOST_PID, 1), row(AGENT_PID, 300)],
  owned: [
    {
      owner: { kind: "session", id: "s" },
      members: [{ pid: 300, startedAtSeconds: 1 }],
    },
  ],
};

interface Around {
  readonly snapshot?: ProcessSnapshot;
  readonly peer?: number | null;
}

function talk(
  path: string,
  { sent, answer = null }: { sent: object; answer?: string | null },
): Promise<CommandFrame[]> {
  return new Promise((resolve, reject) => {
    const frames: CommandFrame[] = [];
    const lines = new LineSplitter();
    const client = connect(path);
    client.write(`${JSON.stringify(sent)}\n`);
    client.on("data", (chunk) => {
      const read = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      for (const line of lines.push(read)) {
        const frame = readFrame(line);
        if (frame !== null) frames.push(frame);
        if (frame?.kind === "confirm") {
          client.write(`${JSON.stringify({ answer })}\n`);
        }
      }
    });
    client.on("error", reject);
    client.on("close", () => {
      resolve(frames);
    });
  });
}

function requestWith(
  token: string,
  given: Partial<CommandRequest> = {},
): object {
  return {
    v: 1,
    token,
    argv: ["task", "list"],
    cwd: "/",
    pid: PERSON_PID,
    stdin: null,
    tty: true,
    width: 80,
    ...given,
  };
}

describe("CommandSocket", () => {
  let root: string;
  let folder: string;
  let socket: CommandSocket;
  let served: CommandRequest[];
  let answers: (string | null)[];

  function socketIn(
    at: string,
    { snapshot = PERSON, peer = null }: Around = {},
  ): CommandSocket {
    return new CommandSocket({
      folder: at,
      hostPid: HOST_PID,
      peerOf: () => Promise.resolve(peer),
      snapshot: () => Promise.resolve(snapshot),
      logger: { warn: () => undefined, info: () => undefined },
      server: {
        serve: async (request: CommandRequest, door: CommandDoor) => {
          served.push(request);
          if (request.argv.includes("ask")) {
            answers.push(await door.ask("confirm", "Sure? "));
          }
          door.send({ kind: "out", text: door.actor.kind });
          door.send({ kind: "exit", code: 0 });
        },
      },
    });
  }

  function replaceSocket(around?: Around): Promise<boolean> {
    socket = socketIn(folder, around);
    return socket.open();
  }

  async function placeOf(at = folder): Promise<CommandPlaceFile> {
    const place = readPlaceFile(await readFile(join(at, "host.json"), "utf8"));
    if (place === null) {
      throw new Error("no place file");
    }
    return place;
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "vk-"));
    folder = join(root, "command");
    served = [];
    answers = [];
    socket = socketIn(folder);
    await socket.open();
  });

  afterEach(async () => {
    await socket.close();
    await rm(root, { recursive: true, force: true });
  });

  it("is a folder, a socket and a file only their owner reaches", async () => {
    const place = await placeOf();
    const modes = await Promise.all(
      [folder, place.socket, join(folder, "host.json")].map(
        async (path) => (await stat(path)).mode % 0o1000,
      ),
    );
    expect(modes).toEqual([0o700, 0o600, 0o600]);
  });

  it("serves a person who holds the token, and answers its questions", async () => {
    const { socket: path, token } = await placeOf();
    await expect(
      talk(path, {
        sent: requestWith(token, { argv: ["ask"] }),
        answer: "y",
      }),
    ).resolves.toEqual([
      { kind: "confirm", text: "Sure? " },
      { kind: "out", text: "person" },
      { kind: "exit", code: 0 },
    ]);
    expect(answers).toEqual(["y"]);
  });

  it("refuses a wrong token, another version and what is no request", async () => {
    const { socket: path, token } = await placeOf();
    for (const wrong of [
      requestWith("other"),
      { ...requestWith(token), v: 99 },
      { hello: 1 },
    ]) {
      const frames = await talk(path, { sent: wrong });
      expect(frames.map(({ kind }) => kind)).toEqual(["err", "exit"]);
    }
    expect(served).toEqual([]);
  });

  it("refuses the shell of an agent, whatever its environment says", async () => {
    await socket.close();
    await replaceSocket({ snapshot: AGENT_AND_PERSON });
    const { socket: path, token } = await placeOf();
    await expect(
      talk(path, { sent: requestWith(token, { pid: AGENT_PID }) }),
    ).resolves.toEqual([
      { kind: "err", text: AGENT_SHELL_REFUSAL },
      { kind: "exit", code: 1 },
    ]);
    expect(served).toEqual([]);
  });

  it.each([
    { who: "the pid of the system", pid: 1 },
    { who: "no pid", pid: 0 },
    { who: "a group", pid: -AGENT_PID },
    { who: "a pid nothing has", pid: 9999 },
    { who: "the host itself", pid: HOST_PID },
  ])("refuses a client that says it is $who", async ({ pid }) => {
    await socket.close();
    await replaceSocket({ snapshot: AGENT_AND_PERSON });
    const { socket: path, token } = await placeOf();
    await expect(
      talk(path, { sent: requestWith(token, { pid }) }),
    ).resolves.toEqual([
      { kind: "err", text: UNKNOWN_CALLER_REFUSAL },
      { kind: "exit", code: 1 },
    ]);
    expect(served).toEqual([]);
  });

  it("believes the system about who calls, and not the client", async () => {
    await socket.close();
    await replaceSocket({ snapshot: AGENT_AND_PERSON, peer: AGENT_PID });
    const { socket: path, token } = await placeOf();
    await expect(
      talk(path, { sent: requestWith(token, { pid: PERSON_PID }) }),
    ).resolves.toEqual([
      { kind: "err", text: AGENT_SHELL_REFUSAL },
      { kind: "exit", code: 1 },
    ]);
    expect(served).toEqual([]);
  });

  it("takes over a stale socket, changes its token, and leaves nothing behind", async () => {
    const before = await placeOf();
    await socket.close();
    await expect(stat(before.socket)).rejects.toThrow("ENOENT");
    await expect(placeOf()).rejects.toThrow("ENOENT");

    await writeFile(join(folder, "host.json"), JSON.stringify(before));
    await writeFile(before.socket, "");
    await expect(replaceSocket()).resolves.toBe(true);
    expect((await placeOf()).token).not.toBe(before.token);
  });

  it("leaves the place to a Verdikt that already serves it", async () => {
    const before = await placeOf();
    const second = socketIn(folder);
    await expect(second.open()).resolves.toBe(false);
    await second.close();
    await expect(placeOf()).resolves.toEqual(before);
  });

  it("goes through a short folder of its own when the path is too long", async () => {
    const deep = join(root, "x".repeat(120), "command");
    const other = socketIn(deep);
    await other.open();
    const { socket: path, token } = await placeOf(deep);
    expect(path.startsWith(deep)).toBe(false);
    await expect(
      talk(path, { sent: requestWith(token) }),
    ).resolves.toHaveLength(2);
    await other.close();
    await expect(stat(path)).rejects.toThrow("ENOENT");
  });
});
