import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { perfFiguresFolder } from "./perf-figures.mts";

interface Guards {
  takeViolations: () => string[];
}

interface Roots {
  home: string;
  allowed: readonly string[];
}

type Environment = Readonly<Record<string, string | undefined>>;

type Check = (target: unknown, operation: string) => void;

declare global {
  var verdiktTestGuards: Guards | undefined;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const WRITERS: Record<string, readonly number[]> = {
  appendFile: [0],
  chmod: [0],
  chown: [0],
  copyFile: [1],
  cp: [1],
  createWriteStream: [0],
  link: [1],
  lutimes: [0],
  mkdir: [0],
  mkdtemp: [0],
  rename: [0, 1],
  rm: [0],
  rmdir: [0],
  symlink: [1],
  truncate: [0],
  unlink: [0],
  utimes: [0],
  writeFile: [0],
};
const WRITE_FLAG = /[wa+]/;
const WRITE_BITS =
  fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT;

function asPath(target: unknown): string | null {
  if (target instanceof URL) return fileURLToPath(target);
  if (Buffer.isBuffer(target)) return target.toString();
  return typeof target === "string" ? target : null;
}

function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder + sep);
}

function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === "function";
}

export function forbiddenWrite(
  target: unknown,
  { home, allowed }: Roots,
): boolean {
  const raw = asPath(target);
  if (raw === null) return false;
  const path = resolve(raw);
  return (
    isInside(path, home) && !allowed.some((folder) => isInside(path, folder))
  );
}

export function writableFolders(repoRoot: string, env: Environment): string[] {
  const figures = perfFiguresFolder(env);
  return figures === null ? [repoRoot] : [repoRoot, figures];
}

export function opensForWriting(flags: unknown): boolean {
  if (typeof flags === "number") return (flags & WRITE_BITS) !== 0;
  return typeof flags === "string" && WRITE_FLAG.test(flags);
}

export function isLocalUrl(input: string | URL | Request): boolean {
  const raw = input instanceof Request ? input.url : input.toString();
  try {
    return LOCAL_HOSTS.has(new URL(raw).hostname);
  } catch {
    return true;
  }
}

function wrap(
  owner: object,
  name: string,
  positions: readonly number[],
  check: Check,
): void {
  const original: unknown = Reflect.get(owner, name);
  if (!isCallable(original)) return;
  Reflect.set(
    owner,
    name,
    function guarded(this: unknown, ...args: unknown[]): unknown {
      for (const position of positions) check(args[position], name);
      return original.apply(this, args);
    },
  );
}

function guardOpen(owner: object, name: string, check: Check): void {
  const original: unknown = Reflect.get(owner, name);
  if (!isCallable(original)) return;
  Reflect.set(
    owner,
    name,
    function guarded(this: unknown, ...args: unknown[]): unknown {
      if (opensForWriting(args[1])) check(args[0], name);
      return original.apply(this, args);
    },
  );
}

function guardFetch(): void {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) =>
    isLocalUrl(input)
      ? realFetch(input, init)
      : Promise.reject(
          new Error(
            `a test tried to reach the network: ${input instanceof Request ? input.url : input.toString()}`,
          ),
        );
}

export function installGuards(roots: Roots): Guards {
  if (globalThis.verdiktTestGuards !== undefined) {
    return globalThis.verdiktTestGuards;
  }
  const violations: string[] = [];
  const check: Check = (target, operation) => {
    if (!forbiddenWrite(target, roots)) return;
    const message = `a test tried ${operation} in the real home: ${asPath(target) ?? ""}. Tests run with a throwaway HOME (scripts/test-env/): write under process.env.HOME or a temporary directory instead.`;
    violations.push(message);
    throw new Error(message);
  };
  for (const [name, positions] of Object.entries(WRITERS)) {
    wrap(fs, name, positions, check);
    wrap(fs, `${name}Sync`, positions, check);
    wrap(fs.promises, name, positions, check);
  }
  guardOpen(fs, "open", check);
  guardOpen(fs, "openSync", check);
  guardOpen(fs.promises, "open", check);
  syncBuiltinESMExports();
  guardFetch();

  const guards: Guards = { takeViolations: () => violations.splice(0) };
  globalThis.verdiktTestGuards = guards;
  return guards;
}

export function takeViolations(): string[] {
  return globalThis.verdiktTestGuards?.takeViolations() ?? [];
}
