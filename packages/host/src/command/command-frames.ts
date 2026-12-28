import {
  type CommandExit,
  isCommandExit,
} from "@repo/host/command/command-exit";

export const COMMAND_PROTOCOL = 1;

export const REQUEST_MAX_BYTES = 1024 * 1024;

export const COMMAND_FOLDER = "command";

export const COMMAND_PLACE_FILE = "host.json";

export interface CommandRequest {
  readonly v: number;
  readonly token: string | null;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly pid: number;
  readonly stdin: string | null;
  readonly tty: boolean;
  readonly width: number | null;
  readonly name: string;
}

export type CommandFrame =
  | { readonly kind: "out"; readonly text: string }
  | { readonly kind: "bytes"; readonly base64: string }
  | { readonly kind: "err"; readonly text: string }
  | { readonly kind: "confirm"; readonly text: string }
  | { readonly kind: "hidden"; readonly text: string }
  | { readonly kind: "exit"; readonly code: CommandExit };

export interface CommandAnswer {
  readonly answer: string | null;
}

export interface CommandPlaceFile {
  readonly v: number;
  readonly socket: string;
  readonly token: string;
}

function parsed(line: string): object | null {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
}

function textAt(value: object, name: string): string | null {
  const found: unknown = Reflect.get(value, name);
  return typeof found === "string" ? found : null;
}

function numberAt(value: object, name: string): number | null {
  const found: unknown = Reflect.get(value, name);
  return typeof found === "number" && Number.isSafeInteger(found)
    ? found
    : null;
}

function isWords(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((word) => typeof word === "string")
  );
}

function nameIn(value: object): string {
  const name = textAt(value, "name") ?? "";
  return /^[a-z][a-z-]{0,30}$/u.test(name) ? name : "verdikt";
}

export function versionOf(line: string): number | null {
  const value = parsed(line);
  return value === null ? null : numberAt(value, "v");
}

export function readRequest(line: string): CommandRequest | null {
  const value = parsed(line);
  if (value === null) {
    return null;
  }
  const argv: unknown = Reflect.get(value, "argv");
  const v = numberAt(value, "v");
  const cwd = textAt(value, "cwd");
  const pid = numberAt(value, "pid");
  const width = numberAt(value, "width");
  if (!isWords(argv) || v === null || cwd === null || pid === null) {
    return null;
  }
  return {
    v,
    token: textAt(value, "token"),
    argv,
    cwd,
    pid,
    stdin: textAt(value, "stdin"),
    tty: Reflect.get(value, "tty") === true,
    width,
    name: nameIn(value),
  };
}

export function readAnswer(line: string): CommandAnswer | null {
  const value = parsed(line);
  if (value === null || !Reflect.has(value, "answer")) {
    return null;
  }
  return { answer: textAt(value, "answer") };
}

export function readFrame(line: string): CommandFrame | null {
  const value = parsed(line);
  if (value === null) {
    return null;
  }
  const kind = textAt(value, "kind");
  if (kind === "exit") {
    const code: unknown = Reflect.get(value, "code");
    return isCommandExit(code) ? { kind, code } : null;
  }
  if (kind === "bytes") {
    const base64 = textAt(value, "base64");
    return base64 === null ? null : { kind, base64 };
  }
  const text = textAt(value, "text");
  if (
    text !== null &&
    (kind === "out" ||
      kind === "err" ||
      kind === "confirm" ||
      kind === "hidden")
  ) {
    return { kind, text };
  }
  return null;
}

export function readPlaceFile(content: string): CommandPlaceFile | null {
  const value = parsed(content);
  if (value === null) {
    return null;
  }
  const v = numberAt(value, "v");
  const socket = textAt(value, "socket");
  const token = textAt(value, "token");
  return v === null || socket === null || token === null
    ? null
    : { v, socket, token };
}

export class LineSplitter {
  private rest = "";
  private readonly decoder = new TextDecoder();

  public push(chunk: Uint8Array): string[] {
    const lines = (
      this.rest + this.decoder.decode(chunk, { stream: true })
    ).split("\n");
    this.rest = lines.pop() ?? "";
    return lines.filter((line) => line !== "");
  }

  public get pending(): number {
    return this.rest.length;
  }

  public end(): string[] {
    const last = this.rest;
    this.rest = "";
    return last === "" ? [] : [last];
  }
}
