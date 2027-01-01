import {
  ServerDeletionDomainService,
  type KeepingTerms,
  type ServerRule,
} from "@repo/core/modules/storage-move/domain/services/server-deletion/server-deletion.domain-service";
import { describe, expect, it } from "vitest";

const DAY_MS = 86_400_000;

const SENT_AT = Date.parse("2026-11-01T00:00:00.000Z");

const ITEM = {
  sentAt: SENT_AT,
  archivedAt: SENT_AT + 10 * DAY_MS,
  now: SENT_AT + 20 * DAY_MS,
  isRunningOut: false,
};

const ALL: KeepingTerms = {
  keep: true,
  maxAgeDays: null,
  afterArchiveDays: null,
  whenFull: "delete",
};

function rule(changes: Partial<ServerRule> = {}): ServerRule {
  return { ...ALL, pending: null, ...changes };
}

describe("ServerDeletionDomainService", () => {
  const deletions = new ServerDeletionDomainService();

  it("deletes nothing under a rule that keeps all", () => {
    expect(deletions.of([rule()], ITEM)).toEqual({ isKept: true, at: null });
  });

  it("keeps nothing it has no rule for", () => {
    expect(deletions.of([], ITEM).isKept).toBe(false);
  });

  it("takes the earliest of the age and of the days after the archive", () => {
    expect(
      deletions.of([rule({ maxAgeDays: 90, afterArchiveDays: 30 })], ITEM).at,
    ).toBe(SENT_AT + 40 * DAY_MS);
  });

  it("takes a full server that makes room for one that deletes now", () => {
    const full = { ...ITEM, isRunningOut: true };

    expect(deletions.of([rule()], full).at).toBe(ITEM.now);
    expect(deletions.of([rule({ whenFull: "stop" })], full).at).toBeNull();
  });

  it("counts a stricter rule that waits from the day it starts, and a softer one that ends before", () => {
    const from = ITEM.now + 7 * DAY_MS;
    const effectiveAt = new Date(from).toISOString();

    expect(
      deletions.of(
        [rule({ maxAgeDays: 1, pending: { effectiveAt, replaces: ALL } })],
        ITEM,
      ).at,
    ).toBe(from);
    expect(
      deletions.of(
        [rule({ keep: false, pending: { effectiveAt, replaces: ALL } })],
        ITEM,
      ).isKept,
    ).toBe(false);
  });
});
