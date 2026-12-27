import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";

export function removalStopped(
  folder: string,
  cause?: unknown,
): ArgumentInvalidException {
  return new ArgumentInvalidException(
    "the folder changed while it was being removed, so the removal stopped",
    { metadata: { folder }, ...(cause instanceof Error ? { cause } : {}) },
  );
}
