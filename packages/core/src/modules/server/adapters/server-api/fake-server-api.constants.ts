export const UNREACHABLE = { ok: false, failure: "unreachable" } as const;

export const UNAUTHORIZED = { ok: false, failure: "unauthorized" } as const;

export function refused<const Reason extends string>(
  reason: Reason,
): {
  readonly ok: false;
  readonly failure: "refused";
  readonly reason: Reason;
} {
  return { ok: false, failure: "refused", reason } as const;
}

export const BUSY = { ...refused("busy"), retryAfterMs: 2_000 } as const;

export type Unanswered = typeof UNREACHABLE | typeof BUSY;

export const FORBIDDEN = refused("forbidden");

export const MEMBER_GONE = refused("member-gone");

export type Unidentified = Unanswered | typeof UNAUTHORIZED;

export type Denied = Unidentified | typeof FORBIDDEN;

export const LINK_UNKNOWN = refused("link-unknown");
