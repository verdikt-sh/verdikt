import { posix } from "node:path";

export interface GitTreeEntry {
  mode: string;
  type: string;
  object: string;
  path: string;
}

export const LINK_MODE = "120000";
const EXECUTABLE_MODE = "100755";
export const MAIN_BRANCHES = ["main", "master"];
const FILE_MODES = new Set(["100644", EXECUTABLE_MODE]);
const TREE_ENTRY = /^(\d+) (\w+) ([0-9a-f]+)\t(.*)$/su;
const BATCH_HEADER = /^([0-9a-f]+) (\w+) (\d+)$/u;
const NEWLINE = 0x0a;

const decoder = new TextDecoder();

export function treeEntriesOf(output: Uint8Array): GitTreeEntry[] {
  return decoder
    .decode(output)
    .split("\0")
    .flatMap((line) => {
      const match = TREE_ENTRY.exec(line);
      if (match === null) {
        return [];
      }
      const [, mode = "", type = "", object = "", path = ""] = match;
      return [{ mode, type, object, path }];
    });
}

export function isFileEntry(entry: GitTreeEntry): boolean {
  return entry.type === "blob" && FILE_MODES.has(entry.mode);
}

export function isExecutableEntry(entry: GitTreeEntry): boolean {
  return entry.mode === EXECUTABLE_MODE;
}

export function isLinkEntry(entry: GitTreeEntry): boolean {
  return entry.type === "blob" && entry.mode === LINK_MODE;
}

export function blobsOf(output: Uint8Array): Map<string, Uint8Array> {
  const blobs = new Map<string, Uint8Array>();
  let at = 0;
  while (at < output.length) {
    const end = output.indexOf(NEWLINE, at);
    if (end === -1) {
      break;
    }
    const match = BATCH_HEADER.exec(decoder.decode(output.subarray(at, end)));
    if (match === null) {
      at = end + 1;
      continue;
    }
    const [, object = "", , size = "0"] = match;
    const start = end + 1;
    const stop = start + Number(size);
    blobs.set(object, output.subarray(start, stop));
    at = stop + 1;
  }
  return blobs;
}

export function linkedPathOf(path: string, target: string): string | null {
  if (posix.isAbsolute(target)) {
    return null;
  }
  const resolved = posix.normalize(posix.join(posix.dirname(path), target));
  return resolved === "." || resolved.startsWith("../") || resolved === ".."
    ? null
    : resolved;
}

export function insideOf(folder: string, path: string): string | null {
  if (path === folder) {
    return "";
  }
  return path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : null;
}

export function textOf(bytes: Uint8Array, maxBytes: number): string {
  return decoder.decode(bytes.subarray(0, maxBytes));
}

export function mainBranchOf(branches: readonly string[]): string | null {
  return MAIN_BRANCHES.find((name) => branches.includes(name)) ?? null;
}
