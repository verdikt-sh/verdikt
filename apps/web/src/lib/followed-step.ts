import type { StepTarget } from "@repo/sdk";

const FOLLOWED: { into: string | null } = { into: null };

export function targetKey(target: StepTarget): string {
  return target.kind === "session"
    ? `session:${target.sessionId}`
    : `step:${target.runId}/${String(target.seq)}`;
}

export function followInto(target: StepTarget): void {
  FOLLOWED.into = targetKey(target);
}

export function isFollowedInto(key: string): boolean {
  return FOLLOWED.into === key;
}

export function stopFollowing(): void {
  FOLLOWED.into = null;
}
