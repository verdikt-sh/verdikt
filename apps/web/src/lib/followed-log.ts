import type { ScriptLogLine } from "@repo/sdk";

const KEPT_LINES = 5000;

export type FollowedLog = {
  lines: ScriptLogLine[];
  dropped: number;
  next: number;
};

export function followedLog(
  log: Pick<FollowedLog, "lines" | "next">,
  change: FollowedLog,
): FollowedLog {
  const fresh = change.lines.filter((line) => line.n >= log.next);
  const joined = fresh.length === 0 ? log.lines : [...log.lines, ...fresh];
  const lines = joined.length > KEPT_LINES ? joined.slice(-KEPT_LINES) : joined;
  const next = Math.max(log.next, change.next);
  return {
    lines,
    dropped: Math.max(change.dropped, lines[0]?.n ?? next),
    next,
  };
}
