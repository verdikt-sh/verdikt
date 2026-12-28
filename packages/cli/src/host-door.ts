import { readFile } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { ClientDoor, DoorCall, DoorOutcome } from "@repo/cli/command-door";
import { framesIn } from "@repo/cli/frame-reader";
import {
  COMMAND_FOLDER,
  COMMAND_PLACE_FILE,
  readPlaceFile,
} from "@repo/host/command/command-frames";

const BUSY: ReadonlySet<string> = new Set(["ECONNREFUSED", "EAGAIN"]);
const TRIED_AGAIN_MS = 100;
const TRIED_AT_MOST = 15;

function connectedOnce(path: string): Promise<Socket | "busy" | null> {
  return new Promise((resolve) => {
    const socket = connect(path);
    socket.once("connect", () => {
      resolve(socket);
    });
    socket.once("error", ({ code = "" }: NodeJS.ErrnoException) => {
      resolve(BUSY.has(code) ? "busy" : null);
    });
  });
}

async function connected(
  path: string,
  signal: AbortSignal,
): Promise<Socket | null> {
  for (let tried = 0; tried < TRIED_AT_MOST && !signal.aborted; tried += 1) {
    const socket = await connectedOnce(path);
    if (socket !== "busy") {
      return socket;
    }
    await pause(TRIED_AGAIN_MS);
  }
  return null;
}

export class HostDoor implements ClientDoor {
  public constructor(private readonly home: string) {}

  public async call({
    request,
    signal,
    heard,
  }: DoorCall): Promise<DoorOutcome> {
    const place = readPlaceFile(
      await readFile(
        join(this.home, COMMAND_FOLDER, COMMAND_PLACE_FILE),
        "utf8",
      ).catch(() => ""),
    );
    const socket =
      place === null ? null : await connected(place.socket, signal);
    if (place === null || socket === null) {
      return { kind: "closed" };
    }
    const leave = (): void => {
      socket.destroy();
    };
    signal.addEventListener("abort", leave);
    socket.write(`${JSON.stringify({ ...request, token: place.token })}\n`);
    try {
      for await (const frame of framesIn(socket)) {
        const answer = await heard(frame);
        if (frame.kind === "exit") {
          return { kind: "ended" };
        }
        if (frame.kind === "confirm" || frame.kind === "hidden") {
          socket.write(`${JSON.stringify({ answer })}\n`);
        }
      }
    } catch {
      return { kind: "cut" };
    } finally {
      signal.removeEventListener("abort", leave);
      socket.destroy();
    }
    return { kind: "cut" };
  }
}
