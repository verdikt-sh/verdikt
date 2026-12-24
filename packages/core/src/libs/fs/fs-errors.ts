const GONE_CODES: ReadonlySet<unknown> = new Set(["ENOENT", "ELOOP"]);
const NOT_THERE_CODES: ReadonlySet<unknown> = new Set(["ENOENT", "ENOTDIR"]);
const OUT_OF_REACH_CODES: ReadonlySet<unknown> = new Set([
  "ENOENT",
  "ELOOP",
  "ENOTDIR",
  "ENAMETOOLONG",
  "EACCES",
  "EPERM",
]);

const READ_ONLY_CODES: ReadonlySet<unknown> = new Set([
  "EACCES",
  "EPERM",
  "EROFS",
]);

export function isMissing(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "ENOENT";
}

export function isGone(error: unknown): boolean {
  return error instanceof Error && GONE_CODES.has(Reflect.get(error, "code"));
}

export function isNotThere(error: unknown): boolean {
  return (
    error instanceof Error && NOT_THERE_CODES.has(Reflect.get(error, "code"))
  );
}

export function isOutOfReach(error: unknown): boolean {
  return (
    error instanceof Error && OUT_OF_REACH_CODES.has(Reflect.get(error, "code"))
  );
}

export function isTaken(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "EEXIST";
}

export function isReadOnly(error: unknown): boolean {
  return (
    error instanceof Error && READ_ONLY_CODES.has(Reflect.get(error, "code"))
  );
}
