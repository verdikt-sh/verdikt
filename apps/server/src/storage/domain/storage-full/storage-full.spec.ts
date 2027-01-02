import { describe, expect, it } from "vitest";

import { roomToMake } from "~/storage/domain/storage-limit/storage-limit";
import {
  firstPolicy,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";

import { fullKinds } from "./storage-full";

const STOPPING: StoragePolicy = {
  ...firstPolicy("documents", 0),
  maxBytes: 100,
  whenFull: "stop",
};

function full(
  policy: StoragePolicy,
  sizes: { bytes?: number; total?: number; maxTotal?: number },
) {
  const { bytes = 0, maxTotal = null } = sizes;
  return fullKinds({
    policies: [policy],
    bytesOf: () => bytes,
    total: sizes.total ?? bytes,
    maxTotal,
  });
}

describe("fullKinds", () => {
  it("names a kind that stops once it holds its limit", () => {
    expect(full(STOPPING, { bytes: 99 })).toEqual([]);
    expect(full(STOPPING, { bytes: 100 })).toEqual(["documents"]);
  });

  it("names a kind that stops from 95% of the limit of the organization", () => {
    const unlimited = { ...STOPPING, maxBytes: null };
    expect(full(unlimited, { total: 94, maxTotal: 100 })).toEqual([]);
    expect(full(unlimited, { total: 95, maxTotal: 100 })).toEqual([
      "documents",
    ]);
  });

  it("never lets a kind that stops take the place of the ones that delete", () => {
    const maxTotal = 10_000;
    const chunk = 200;
    let conversations = 6000;
    let documents = 3500;
    for (let hour = 0; hour < 2000; hour += 1) {
      const isStopped = full(
        { ...STOPPING, maxBytes: null },
        { total: conversations + documents, maxTotal },
      ).includes("documents");
      documents += isStopped ? 0 : 10;
      const rooms = roomToMake({
        maxBytes: maxTotal,
        total: conversations + documents,
        deletable: [{ kind: "conversations", bytes: conversations }],
      });
      for (const { bytes } of rooms) {
        conversations -= Math.ceil(bytes / chunk) * chunk;
      }
    }

    expect(conversations).toBe(6000);
  });

  it("never names a kind that deletes, or that is not kept", () => {
    expect(full({ ...STOPPING, whenFull: "delete" }, { bytes: 200 })).toEqual(
      [],
    );
    expect(full({ ...STOPPING, keep: false }, { bytes: 200 })).toEqual([]);
  });
});
