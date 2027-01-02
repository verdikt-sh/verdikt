const SECOND_MS = 1_000;

const MINUTE_MS = 60 * SECOND_MS;

const SPREAD = 0.2;

export interface Backoff {
  firstMs: number;
  ceilingMs: number;
}

export const SOON: Backoff = {
  firstMs: 5 * SECOND_MS,
  ceilingMs: 5 * MINUTE_MS,
};

export const SLOWLY: Backoff = {
  firstMs: 5 * SECOND_MS,
  ceilingMs: 30 * MINUTE_MS,
};

export const RESEND_AGAIN: Backoff = {
  firstMs: 10 * MINUTE_MS,
  ceilingMs: 24 * 60 * MINUTE_MS,
};

export const RESTORE_TOLD_FOR_MS = 7 * 24 * 60 * MINUTE_MS;

export const RETRY_AFTER_CEILING_MS = 2 * MINUTE_MS;

export const SHOWN_AFTER = { attempts: 3, ms: MINUTE_MS };

export const RESTED_AFTER_MS = { saved: 15 * SECOND_MS, checked: MINUTE_MS };

export const SOCKET_RETRY_DELAYS_MS: readonly number[] = [
  2, 5, 5, 5, 5, 10, 10, 10, 60,
].map((seconds) => seconds * SECOND_MS);

export const SOCKET_RETRY_LAST_MS = 2 * MINUTE_MS;

export const SOCKET_HELD_MS = 2 * SECOND_MS;

export const LIVE_UPDATES_OFF_AFTER = 3;

export const SERVER_TROUBLE_AFTER = 3;

export const CONTENTS_AT_ONCE = { rows: 4, bytes: 8 * 1024 * 1024 };

export const LONGEST_WAIT_MS = SLOWLY.ceilingMs * (1 + SPREAD);

export function spread(ms: number, random: number): number {
  return Math.round(ms * (1 - SPREAD + 2 * SPREAD * random));
}

export function backoffMs(
  { firstMs, ceilingMs }: Backoff,
  { attempts, random }: { attempts: number; random: number },
): number {
  const doubled = firstMs * 2 ** Math.min(attempts - 1, 30);
  return spread(Math.min(doubled, ceilingMs), random);
}

export function atLeast(ms: number, retryAfterMs: number | null): number {
  return Math.max(ms, Math.min(retryAfterMs ?? 0, RETRY_AFTER_CEILING_MS));
}
