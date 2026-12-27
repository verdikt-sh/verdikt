import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";
import { AT_THE_TERMINAL } from "@repo/host/command/actor";
import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import {
  COMMAND_PLACE_FILE,
  COMMAND_PROTOCOL,
  type CommandFrame,
  type CommandRequest,
  LineSplitter,
  readAnswer,
  readPlaceFile,
  readRequest,
  REQUEST_MAX_BYTES,
  versionOf,
} from "@repo/host/command/command-frames";
import type { CommandServer } from "@repo/host/command/command-server";
import {
  asksJson,
  COMMAND_NAME,
  errorText,
} from "@repo/host/command/command-voice";
import { type CallerOrigin, originOf } from "@repo/host/command/parent-process";

const SOCKET_FILE = "host.sock";
const SOCKET_PATH_LONGEST = 103;
const TOKEN_BYTES = 32;
const OWNER_ONLY_FOLDER = 0o700;
const OWNER_ONLY_FILE = 0o600;
const FIRST_LINE_MS = 10_000;

export const AGENT_SHELL_REFUSAL =
  "This shell belongs to an agent of Verdikt. Run verdikt from the session itself.";

export const UNKNOWN_CALLER_REFUSAL =
  "Verdikt cannot tell which program runs this command. Run verdikt from a terminal.";

export interface CommandSocketInput {
  readonly folder: string;
  readonly server: Pick<CommandServer, "serve">;
  readonly snapshot: () => Promise<ProcessSnapshot>;
  readonly peerOf: (socketFd: number) => Promise<number | null>;
  readonly hostPid: number;
  readonly logger: Pick<LoggerPort, "warn" | "info">;
}

interface Refusal {
  readonly code: string;
  readonly text: string;
  readonly exit: CommandExit;
}

const UNREAD: Refusal = {
  code: "COMMAND.UNREADABLE",
  text: "Verdikt could not read this command.",
  exit: COMMAND_EXIT.refused,
};

const REFUSED_ORIGINS: Readonly<Record<CallerOrigin, Refusal | null>> = {
  person: null,
  "agent-or-script": {
    code: "COMMAND.AGENT_SHELL",
    text: AGENT_SHELL_REFUSAL,
    exit: COMMAND_EXIT.refused,
  },
  unknown: {
    code: "COMMAND.UNKNOWN_CALLER",
    text: UNKNOWN_CALLER_REFUSAL,
    exit: COMMAND_EXIT.refused,
  },
};

function descriptorOf(socket: Socket): number | null {
  const handle: unknown = Reflect.get(socket, "_handle");
  const fd: unknown = Reflect.get(Object(handle), "fd");
  return typeof fd === "number" && fd >= 0 ? fd : null;
}

function isSameToken(given: string | null, token: string): boolean {
  const left = Buffer.from(given ?? "");
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

class SocketConnection {
  private readonly lines = new LineSplitter();
  private readonly waiting: string[] = [];
  private readonly left = new AbortController();
  private readonly first = Promise.withResolvers<string | null>();
  private heardFirst = false;
  private bytes = 0;
  private answer: ((line: string | null) => void) | null = null;

  public constructor(private readonly socket: Socket) {
    socket.on("data", (chunk: Buffer) => {
      this.heard(chunk);
    });
    socket.on("error", () => {
      socket.destroy();
    });
    socket.once("close", () => {
      this.left.abort();
      this.first.resolve(null);
      this.answer?.(null);
    });
  }

  public get descriptor(): number | null {
    return descriptorOf(this.socket);
  }

  public get signal(): AbortSignal {
    return this.left.signal;
  }

  public firstLine(): Promise<string | null> {
    return this.first.promise;
  }

  public send(frame: CommandFrame): void {
    if (!this.socket.destroyed && this.socket.writable) {
      this.socket.write(`${JSON.stringify(frame)}\n`);
    }
  }

  public async ask(
    kind: "confirm" | "hidden",
    text: string,
  ): Promise<string | null> {
    this.send({ kind, text });
    const line = await this.nextLine();
    return line === null ? null : (readAnswer(line)?.answer ?? null);
  }

  public end(): void {
    this.socket.end();
  }

  private nextLine(): Promise<string | null> {
    const known = this.waiting.shift();
    if (known !== undefined || this.left.signal.aborted) {
      return Promise.resolve(known ?? null);
    }
    return new Promise((resolve) => {
      this.answer = (line) => {
        this.answer = null;
        resolve(line);
      };
    });
  }

  private heard(chunk: Buffer): void {
    this.bytes += chunk.length;
    if (this.bytes > REQUEST_MAX_BYTES) {
      this.first.resolve("");
      this.socket.pause();
      return;
    }
    for (const line of this.lines.push(chunk)) {
      if (!this.heardFirst) {
        this.heardFirst = true;
        this.first.resolve(line);
      } else if (this.answer === null) {
        this.waiting.push(line);
      } else {
        this.answer(line);
      }
    }
  }
}

export class CommandSocket {
  private readonly token = randomBytes(TOKEN_BYTES).toString("base64url");
  private readonly sockets = new Set<Socket>();
  private listening: { server: Server; path: string } | null = null;
  private ownFolder: string | null = null;

  public constructor(private readonly input: CommandSocketInput) {}

  public async open(): Promise<boolean> {
    const { folder, logger } = this.input;
    await this.ownerOnly(folder);
    const path = await this.socketPath();
    if (await this.isServed()) {
      logger.warn("another Verdikt already takes the commands of this folder");
      return false;
    }
    await rm(path, { force: true });
    const server = createServer((socket) => {
      this.sockets.add(socket);
      socket.once("close", () => {
        this.sockets.delete(socket);
      });
      this.received(new SocketConnection(socket)).catch((error: unknown) => {
        logger.warn("a command connection failed", { err: error });
        socket.destroy();
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(path, () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.listening = { server, path };
    await chmod(path, OWNER_ONLY_FILE);
    await this.writePlace(path);
    return true;
  }

  public async close(): Promise<void> {
    const { listening, ownFolder } = this;
    this.listening = null;
    if (listening === null) {
      return;
    }
    const place = join(this.input.folder, COMMAND_PLACE_FILE);
    const written = await readFile(place, "utf8").catch(() => "");
    if (readPlaceFile(written)?.token === this.token) {
      await rm(place, { force: true });
    }
    const closed = new Promise<void>((resolve) => {
      listening.server.close(() => {
        resolve();
      });
    });
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await closed;
    await rm(listening.path, { force: true });
    if (ownFolder !== null) {
      await rm(ownFolder, { recursive: true, force: true });
    }
  }

  private async ownerOnly(folder: string): Promise<void> {
    await mkdir(folder, { recursive: true, mode: OWNER_ONLY_FOLDER });
    const found = await lstat(folder);
    if (!found.isDirectory() || found.uid !== process.getuid?.()) {
      throw new Error("the command folder is not a folder of this user");
    }
    await chmod(folder, OWNER_ONLY_FOLDER);
  }

  private async socketPath(): Promise<string> {
    const path = join(this.input.folder, SOCKET_FILE);
    if (Buffer.byteLength(path) <= SOCKET_PATH_LONGEST) {
      return path;
    }
    this.ownFolder = await mkdtemp(join(tmpdir(), "verdikt-"));
    await this.ownerOnly(this.ownFolder);
    return join(this.ownFolder, SOCKET_FILE);
  }

  private async isServed(): Promise<boolean> {
    const place = join(this.input.folder, COMMAND_PLACE_FILE);
    const socket = readPlaceFile(
      await readFile(place, "utf8").catch(() => ""),
    )?.socket;
    if (socket === undefined) {
      return false;
    }
    return new Promise((resolve) => {
      const trying = connect(socket);
      trying.once("connect", () => {
        trying.destroy();
        resolve(true);
      });
      trying.once("error", () => {
        resolve(false);
      });
    });
  }

  private async writePlace(socket: string): Promise<void> {
    const place = join(this.input.folder, COMMAND_PLACE_FILE);
    const draft = `${place}.${String(process.pid)}`;
    await writeFile(
      draft,
      JSON.stringify({ v: COMMAND_PROTOCOL, socket, token: this.token }),
      { mode: OWNER_ONLY_FILE },
    );
    await rename(draft, place);
  }

  private async received(connection: SocketConnection): Promise<void> {
    const { descriptor } = connection;
    const peer =
      descriptor === null ? null : await this.input.peerOf(descriptor);
    const line = await Promise.race([
      connection.firstLine(),
      new Promise<null>((resolve) => {
        setTimeout(resolve, FIRST_LINE_MS, null).unref();
      }),
    ]);
    const request = line === null ? null : readRequest(line);
    const refusal = await this.refusalOf(line ?? "", { request, peer });
    if (refusal !== null || request === null) {
      const { code, text } = refusal ?? UNREAD;
      connection.send({
        kind: "err",
        text: errorText(
          { code, message: text, help: null },
          {
            json: asksJson(request?.argv ?? []),
            name: request?.name ?? COMMAND_NAME,
            width: request?.width ?? null,
          },
        ),
      });
      connection.send({
        kind: "exit",
        code: (refusal ?? UNREAD).exit,
      });
      connection.end();
      return;
    }
    await this.input.server.serve(request, {
      actor: AT_THE_TERMINAL,
      signal: connection.signal,
      send: (frame) => {
        connection.send(frame);
      },
      tool: null,
      ask: (kind, text) => connection.ask(kind, text),
    });
    connection.end();
  }

  private async refusalOf(
    line: string,
    { request, peer }: { request: CommandRequest | null; peer: number | null },
  ): Promise<Refusal | null> {
    const version = versionOf(line);
    if (version !== null && version !== COMMAND_PROTOCOL) {
      return {
        code: "COMMAND.OTHER_VERSION",
        text: "This verdikt command and the open Verdikt are of two versions. Update the older one.",
        exit: COMMAND_EXIT.refused,
      };
    }
    if (request === null) {
      return null;
    }
    if (!isSameToken(request.token, this.token)) {
      return {
        code: "COMMAND.RESTARTED",
        text: "Verdikt has restarted. Run the command again.",
        exit: COMMAND_EXIT.refused,
      };
    }
    const { hostPid, snapshot } = this.input;
    return REFUSED_ORIGINS[
      originOf({
        pid: peer ?? request.pid,
        hostPid,
        snapshot: await snapshot(),
      })
    ];
  }
}
