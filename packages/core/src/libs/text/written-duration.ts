const SECOND_MS = 1000;
const UNIT_MS: Readonly<Record<string, number>> = {
  s: SECOND_MS,
  m: 60 * SECOND_MS,
  h: 60 * 60 * SECOND_MS,
};
const LONGEST_MS = 24 * 60 * 60 * SECOND_MS;
const WRITTEN = /^(?<amount>\d+)(?<unit>[smh])$/u;

export const DURATION_WORDS = "90s, 10m or 2h, from 1s to 24h";

export function writtenDurationMs(written: string): number | null {
  const groups = WRITTEN.exec(written)?.groups ?? null;
  const unit = UNIT_MS[groups?.unit ?? ""] ?? null;
  if (groups === null || unit === null) {
    return null;
  }
  const duration = Number(groups.amount) * unit;
  return duration >= SECOND_MS && duration <= LONGEST_MS ? duration : null;
}
