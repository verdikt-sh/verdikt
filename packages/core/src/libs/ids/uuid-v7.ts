import { getRandomValues } from "node:crypto";

const UUID_BYTES = 16;
const TIMESTAMP_BYTES = 6;
const VERSION_BYTE = 6;
const VARIANT_BYTE = 8;
const BYTE = 256;
const GROUPS = [8, 4, 4, 4, 12] as const;

export function uuidV7(at: Date): string {
  const bytes = getRandomValues(new Uint8Array(UUID_BYTES));
  let time = at.getTime();
  for (let index = TIMESTAMP_BYTES - 1; index >= 0; index -= 1) {
    bytes[index] = time % BYTE;
    time = Math.floor(time / BYTE);
  }
  bytes[VERSION_BYTE] = ((bytes[VERSION_BYTE] ?? 0) % 16) + 0x70;
  bytes[VARIANT_BYTE] = ((bytes[VARIANT_BYTE] ?? 0) % 64) + 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  const text = hex.join("");
  const groups: string[] = [];
  let start = 0;
  for (const length of GROUPS) {
    groups.push(text.slice(start, start + length));
    start += length;
  }
  return groups.join("-");
}

export function uuidV7From(at: Date): string {
  const time = at
    .getTime()
    .toString(16)
    .padStart(TIMESTAMP_BYTES * 2, "0");
  return `${time.slice(0, GROUPS[0])}-${time.slice(GROUPS[0])}`;
}
