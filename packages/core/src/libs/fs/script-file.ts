import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  type FileHandle,
  lstat,
  mkdir,
  open,
  realpath,
} from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative, sep } from "node:path";

export const SCRIPT_MAX_BYTES = 256 * 1024;

export const DIGEST_MAX_BYTES = 128 * 1024 * 1024;

const SCRIPT_MODE = 0o755;
const READ_TIMEOUT_MS = 5000;
const DIGEST_TIMEOUT_MS = 30_000;
const MISSING_CODES: ReadonlySet<unknown> = new Set([
  "ENOENT",
  "ENOTDIR",
  "ENAMETOOLONG",
]);
const LINK_CODES: ReadonlySet<unknown> = new Set(["ELOOP", "EMLINK"]);
const STRICT_UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

interface RootedScriptPath {
  root: string;
  path: string;
}

type ScriptPresence = "file" | "link" | "missing" | "other" | "unreadable";

interface NoScriptBytes {
  kind: "link" | "missing" | "other" | "too-big" | "unreadable";
}

type ScriptFileRead = { kind: "file"; bytes: Uint8Array } | NoScriptBytes;

export type ScriptText =
  | { kind: "file"; content: string }
  | NoScriptBytes
  | { kind: "not-text" };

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

export function sameName(one: string, other: string): boolean {
  return one.normalize("NFC") === other.normalize("NFC");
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

async function isNamedSo(
  root: string,
  segments: readonly string[],
): Promise<boolean> {
  const [real, realRoot] = await Promise.all([
    realpath(join(root, ...segments)),
    realpath(root),
  ]);
  return sameName(relative(realRoot, real), join(...segments));
}

export async function isReplaceableFileAt({
  root,
  path,
}: RootedScriptPath): Promise<boolean> {
  const segments = segmentsBelow(path);
  if (segments === null) {
    return false;
  }
  let linked = false;
  try {
    for (const at of segments.keys()) {
      const info = await lstat(join(root, ...segments.slice(0, at + 1)));
      if (info.isDirectory() === (at === segments.length - 1)) {
        return false;
      }
      linked ||= info.isSymbolicLink();
    }
    return linked || (await isNamedSo(root, segments));
  } catch (error) {
    return failedKind(error) === "missing";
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

export async function writeScriptFile({
  content,
  ...at
}: RootedScriptPath & { content: string }): Promise<void> {
  const there = await scriptPresenceAt(at);
  if (there !== "file" && there !== "missing") {
    throw new Error("a script cannot be written there", {
      cause: { path: at.path, presence: there },
    });
  }
  const full = join(at.root, normalize(at.path));
  await mkdir(dirname(full), { recursive: true });
  const handle = await open(
    full,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_TRUNC |
      constants.O_NOFOLLOW,
    SCRIPT_MODE,
  );
  try {
    await handle.writeFile(content);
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

export function scriptTextOf(read: ScriptFileRead): ScriptText {
  if (read.kind !== "file") {
    return read;
  }
  const content = strictUtf8(read.bytes);
  return content === null ? { kind: "not-text" } : { kind: "file", content };
}

export type FileDigest =
  | { kind: "digest"; target: string | null; sha256: string }
  | { kind: "missing" | "other" | "unreadable" };

async function sha256Of(handle: FileHandle): Promise<string | null> {
  const hash = createHash("sha256");
  let length = 0;
  const chunks: AsyncIterable<Buffer> = handle.createReadStream({
    autoClose: false,
    signal: AbortSignal.timeout(DIGEST_TIMEOUT_MS),
  });
  for await (const bytes of chunks) {
    length += bytes.length;
    if (length > DIGEST_MAX_BYTES) {
      return null;
    }
    hash.update(bytes);
  }
  return hash.digest("hex");
}

async function digestAt(
  real: string,
  target: string | null,
): Promise<FileDigest> {
  const handle = await open(
    real,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!(await handle.stat()).isFile()) {
      return { kind: "other" };
    }
    const sha256 = await sha256Of(handle);
    return sha256 === null
      ? { kind: "unreadable" }
      : { kind: "digest", target, sha256 };
  } finally {
    await handle.close();
  }
}

export async function fileDigestAt({
  root,
  path,
}: RootedScriptPath): Promise<FileDigest> {
  const segments = segmentsBelow(path);
  if (segments === null) {
    return { kind: "other" };
  }
  try {
    const [real, realRoot] = await Promise.all([
      realpath(join(root, ...segments)),
      realpath(root),
    ]);
    const below = relative(realRoot, real);
    const target = segmentsBelow(below) === null ? real : below;
    return await digestAt(real, target === join(...segments) ? null : target);
  } catch (error) {
    return { kind: failedKind(error) === "missing" ? "missing" : "unreadable" };
  }
}
