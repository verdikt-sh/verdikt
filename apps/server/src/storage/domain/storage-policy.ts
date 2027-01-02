import type { PruneGrant, PruneLimits } from "~/storage/domain/row-prune";
import type { StoredKindName, StoredSize } from "~/storage/domain/stored-kind";

const DAY_MS = 86_400_000;

export const DELETION_DELAY_MS = 7 * DAY_MS;

export type WhenFull = "delete" | "stop";

export interface StorageLimits {
  keep: boolean;
  maxAgeDays: number | null;
  afterArchiveDays: number | null;
  maxBytes: number | null;
  whenFull: WhenFull;
}

export interface AskedLimitsInput {
  keep: boolean;
  maxAgeDays: number | null;
  afterArchiveDays?: number | null | undefined;
  maxBytes: number | null;
  whenFull?: WhenFull | undefined;
}

export interface PendingLimits extends StoredSize {
  limits: StorageLimits;
  effectiveAt: Date;
}

export interface StoragePolicy extends StorageLimits {
  kind: StoredKindName;
  revision: number;
  confirmed: boolean;
  pending: PendingLimits | null;
}

export function firstPolicy(
  kind: StoredKindName,
  conversationsMaxBytes: number,
): StoragePolicy {
  const isCapped = kind === "conversations";
  const keep = !isCapped || conversationsMaxBytes > 0;
  return {
    kind,
    keep,
    maxAgeDays: null,
    afterArchiveDays: null,
    maxBytes: isCapped && keep ? conversationsMaxBytes : null,
    whenFull: "delete",
    revision: 1,
    confirmed: false,
    pending: null,
  };
}

export function limitsOf({
  keep,
  maxAgeDays,
  afterArchiveDays,
  maxBytes,
  whenFull,
}: StorageLimits): StorageLimits {
  return { keep, maxAgeDays, afterArchiveDays, maxBytes, whenFull };
}

export function askedLimits(policy: StoragePolicy): StorageLimits {
  return policy.pending?.limits ?? limitsOf(policy);
}

export function completed(
  asked: AskedLimitsInput,
  policy: StoragePolicy | null,
): StorageLimits {
  const known = policy === null ? null : askedLimits(policy);
  return {
    keep: asked.keep,
    maxAgeDays: asked.maxAgeDays,
    afterArchiveDays:
      asked.afterArchiveDays === undefined
        ? (known?.afterArchiveDays ?? null)
        : asked.afterArchiveDays,
    maxBytes: asked.maxBytes,
    whenFull: asked.whenFull ?? known?.whenFull ?? "delete",
  };
}

export function startsAt(
  { effectiveAt }: { effectiveAt: Date },
  heldUntil: Date | null,
): Date {
  return heldUntil !== null && heldUntil > effectiveAt
    ? heldUntil
    : effectiveAt;
}

export function deletedPast({
  maxBytes,
  whenFull,
}: StorageLimits): number | null {
  return whenFull === "delete" ? maxBytes : null;
}

export function afterDelay(at: Date): Date {
  return new Date(at.getTime() + DELETION_DELAY_MS);
}

interface PruneOf {
  now: Date;
  grant: PruneGrant | null;
}

export const KEEP_ALL: StorageLimits = {
  keep: true,
  maxAgeDays: null,
  afterArchiveDays: null,
  maxBytes: null,
  whenFull: "delete",
};

export function pruneLimitsOf(
  limits: StorageLimits,
  { now, grant }: PruneOf,
): PruneLimits {
  const { keep, maxAgeDays, afterArchiveDays } = limits;
  return {
    keep,
    maxAgeDays,
    maxBytes: deletedPast(limits),
    archivedBefore:
      keep && afterArchiveDays !== null
        ? new Date(now.getTime() - afterArchiveDays * DAY_MS)
        : null,
    grant,
  };
}

const NEVER_STOP: ReadonlySet<StoredKindName> = new Set([
  "comments",
  "replaced-documents",
]);

export function canStop(kind: StoredKindName): boolean {
  return !NEVER_STOP.has(kind);
}

export function isLower(next: number | null, current: number | null): boolean {
  return next !== null && (current === null || next < current);
}

export function isStricter(
  next: StorageLimits,
  current: StorageLimits,
): boolean {
  if (!current.keep) {
    return false;
  }
  return (
    !next.keep ||
    isLower(next.maxAgeDays, current.maxAgeDays) ||
    isLower(next.afterArchiveDays, current.afterArchiveDays) ||
    isLower(deletedPast(next), deletedPast(current)) ||
    (next.whenFull === "delete" && current.whenFull === "stop")
  );
}

export interface AskedPolicy {
  policy: StoragePolicy;
  limits: StorageLimits;
  leaving: StoredSize;
  takesFromOthers: boolean;
  at: Date;
}

export function effectiveAtOf({
  policy,
  limits,
  leaving,
  takesFromOthers,
  at,
}: AskedPolicy): Date | null {
  const isFirstDeletion = !policy.confirmed && leaving.count > 0;
  return isFirstDeletion ||
    takesFromOthers ||
    isStricter(limits, limitsOf(policy))
    ? afterDelay(at)
    : null;
}

function higher(one: number | null, other: number | null): number | null {
  return one === null || other === null ? null : Math.max(one, other);
}

function loosestSize(
  one: StorageLimits,
  other: StorageLimits,
): Pick<StorageLimits, "maxBytes" | "whenFull"> {
  if (one.whenFull !== other.whenFull) {
    const { maxBytes } = one.whenFull === "stop" ? one : other;
    return { maxBytes, whenFull: "stop" };
  }
  return {
    maxBytes: higher(one.maxBytes, other.maxBytes),
    whenFull: one.whenFull,
  };
}

export function limitsInForce(policy: StoragePolicy): StorageLimits {
  const current = limitsOf(policy);
  if (policy.pending === null) {
    return current;
  }
  const next = policy.pending.limits;
  if (!current.keep || !next.keep) {
    return current.keep ? current : next;
  }
  return {
    keep: true,
    maxAgeDays: higher(current.maxAgeDays, next.maxAgeDays),
    afterArchiveDays: higher(current.afterArchiveDays, next.afterArchiveDays),
    ...loosestSize(current, next),
  };
}
