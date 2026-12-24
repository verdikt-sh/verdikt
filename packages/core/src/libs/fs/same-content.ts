import { createHash } from "node:crypto";

const POINTER_MAX_BYTES = 1024;
const POINTER =
  /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n(?:.*\n)*?oid sha256:([0-9a-f]{64})\nsize (\d+)\n/u;

function pointedBy(bytes: Uint8Array): { oid: string; size: number } | null {
  if (bytes.length > POINTER_MAX_BYTES) {
    return null;
  }
  const match = POINTER.exec(new TextDecoder().decode(bytes));
  return match === null
    ? null
    : { oid: match[1] ?? "", size: Number(match[2]) };
}

export function largeFileDigestOf(held: Uint8Array): string | null {
  return pointedBy(held)?.oid ?? null;
}

export function sameContent(held: Uint8Array, onDisk: Uint8Array): boolean {
  if (Buffer.compare(held, onDisk) === 0) {
    return true;
  }
  const pointed = pointedBy(held);
  return (
    pointed !== null &&
    pointed.size === onDisk.length &&
    pointed.oid === createHash("sha256").update(onDisk).digest("hex")
  );
}
