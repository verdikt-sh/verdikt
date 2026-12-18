import { constants, type Stats } from "node:fs";
import { type FileHandle, lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, normalize, sep } from "node:path";

export const SCRIPT_MAX_BYTES = 256 * 1024;

const READ_TIMEOUT_MS = 5000;
const MISSING_CODES: ReadonlySet<unknown> = new Set(["ENOENT", "ENOTDIR"]);
const LINK_CODES: ReadonlySet<unknown> = new Set(["ELOOP", "EMLINK"]);
const STRICT_UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

interface RootedScriptPath {
  root: string;
  path: string;
}

type ScriptPresence = "file" | "link" | "missing" | "other" | "unreadable";

type ScriptFileRead =
  | { kind: "file"; bytes: Uint8Array }
  | { kind: "link" | "missing" | "other" | "too-big" | "unreadable" };

type Walk =
  | { kind: "inside"; full: string; segments: string[] }
  | { kind: "link" | "missing" | "other" | "unreadable" };

function codeOf(error: unknown): unknown {
  return error instanceof Error ? Reflect.get(error, "code") : null;
}

function failedKind(error: unknown): "link" | "missing" | "unreadable" {
  const code = codeOf(error);
  if (MISSING_CODES.has(code)) {
    return "missing";
  }
  return LINK_CODES.has(code) ? "link" : "unreadable";
}

function segmentsBelow(path: string): string[] | null {
  if (isAbsolute(path)) {
    return null;
  }
  const segments = normalize(path)
    .split(sep)
    .filter((segment) => segment !== "" && segment !== ".");
  return segments.length === 0 || segments.includes("..") ? null : segments;
}

async function walkedTo({ root, path }: RootedScriptPath): Promise<Walk> {
  const segments = segmentsBelow(path);
  if (segments === null) {
    return { kind: "other" };
  }
  let folder = root;
  for (const segment of segments.slice(0, -1)) {
    folder = join(folder, segment);
    try {
      const info = await lstat(folder);
      if (info.isSymbolicLink()) {
        return { kind: "link" };
      }
      if (!info.isDirectory()) {
        return { kind: "missing" };
      }
    } catch (error) {
      return { kind: failedKind(error) };
    }
  }
  return { kind: "inside", full: join(root, ...segments), segments };
}

export async function scriptPresenceAt(
  input: RootedScriptPath,
): Promise<ScriptPresence> {
  const walk = await walkedTo(input);
  if (walk.kind !== "inside") {
    return walk.kind;
  }
  try {
    const info = await lstat(walk.full);
    if (info.isSymbolicLink()) {
      return "link";
    }
    return info.isFile() ? "file" : "other";
  } catch (error) {
    return failedKind(error) === "missing" ? "missing" : "unreadable";
  }
}

interface OpenedScript {
  handle: FileHandle;
  root: string;
  full: string;
  segments: string[];
}

async function stillInside(
  { root, full, segments }: OpenedScript,
  info: Stats,
): Promise<boolean> {
  const [there, real, realRoot] = await Promise.all([
    lstat(full),
    realpath(full),
    realpath(root),
  ]);
  return (
    there.ino === info.ino &&
    there.dev === info.dev &&
    real === join(realRoot, ...segments)
  );
}

async function bytesOf(opened: OpenedScript): Promise<ScriptFileRead> {
  const info = await opened.handle.stat();
  if (!info.isFile()) {
    return { kind: "other" };
  }
  if (!(await stillInside(opened, info))) {
    return { kind: "link" };
  }
  const { handle } = opened;
  if (info.size > SCRIPT_MAX_BYTES) {
    return { kind: "too-big" };
  }
  const bytes = await handle.readFile({
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  return bytes.length > SCRIPT_MAX_BYTES
    ? { kind: "too-big" }
    : { kind: "file", bytes: new Uint8Array(bytes) };
}

export async function readScriptFile(
  input: RootedScriptPath,
): Promise<ScriptFileRead> {
  const walk = await walkedTo(input);
  if (walk.kind !== "inside") {
    return { kind: walk.kind };
  }
  let handle: FileHandle;
  try {
    handle = await open(
      walk.full,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    return { kind: failedKind(error) };
  }
  try {
    return await bytesOf({
      handle,
      root: input.root,
      full: walk.full,
      segments: walk.segments,
    });
  } catch {
    return { kind: "unreadable" };
  } finally {
    await handle.close();
  }
}

export function strictUtf8(bytes: Uint8Array): string | null {
  try {
    return STRICT_UTF8.decode(bytes);
  } catch {
    return null;
  }
}
