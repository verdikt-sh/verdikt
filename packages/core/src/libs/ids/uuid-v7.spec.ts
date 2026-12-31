import { uuidsV7InOrder, uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { describe, expect, it } from "vitest";

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

describe("uuidsV7InOrder", () => {
  it("gives ids that sort in the order they are given, at one same time", () => {
    const ids = uuidsV7InOrder(50, new Date("2026-11-14T10:00:00.000Z"));

    expect(new Set(ids).size).toBe(50);
    expect(ids.every((id) => UUID_V7.test(id))).toBe(true);
    expect(ids.toSorted()).toEqual(ids);
  });
});

describe("uuidV7", () => {
  it("writes a version 7 UUID with the RFC variant", () => {
    expect(uuidV7(new Date("2026-11-14T10:00:00.000Z"))).toMatch(UUID_V7);
  });

  it("keeps every random digit, and the version and variant, over many draws", () => {
    const at = new Date("2026-11-14T10:00:00.000Z");
    const ids = Array.from({ length: 4000 }, () => uuidV7(at));
    const digitsAt = (index: number) =>
      new Set(ids.map((id) => id.charAt(index))).size;

    expect(ids.filter((id) => !UUID_V7.test(id))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(digitsAt(14)).toBe(1);
    expect(digitsAt(19)).toBe(4);
    expect(
      [15, 16, 17, 20, 21, 22, 24, 35].filter((index) => digitsAt(index) < 16),
    ).toEqual([]);
  });

  it("starts with the milliseconds of the time it is given", () => {
    const at = new Date(0x01_23_45_67_89_ab);

    expect(uuidV7(at).slice(0, 13)).toBe("01234567-89ab");
  });

  it("sorts by time, and differs at the same millisecond", () => {
    const earlier = uuidV7(new Date("2026-11-14T10:00:00.000Z"));
    const later = uuidV7(new Date("2026-11-14T10:00:00.001Z"));
    const twin = uuidV7(new Date("2026-11-14T10:00:00.001Z"));

    expect(earlier < later).toBe(true);
    expect(twin).not.toBe(later);
  });
});
