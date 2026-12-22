import type { ReleaseChannel } from "@repo/host/host-protocol";

import { isShippedChannel } from "./channel.js";

export type RestartPolicy = {
  baseDelayMs: number;
  maxDelayMs: number;
  stableAfterMs: number;
  maxFailedStarts: number;
  bootDeadlineMs: number;
  migrationDeadlineMs: number;
};

export const DEFAULT_RESTART_POLICY: RestartPolicy = {
  baseDelayMs: 250,
  maxDelayMs: 10_000,
  stableAfterMs: 30_000,
  maxFailedStarts: 5,
  bootDeadlineMs: 30_000,
  migrationDeadlineMs: 600_000,
};

const BOOT_DEADLINE_VARIABLE = "VERDIKT_HOST_BOOT_DEADLINE_MS";

export type RestartPolicyOverride =
  | { problem: string }
  | { problem: null; policy: RestartPolicy };

export function hostRestartPolicy({
  env,
  channel,
}: {
  env: NodeJS.ProcessEnv;
  channel: ReleaseChannel;
}): RestartPolicyOverride {
  const value = isShippedChannel(channel)
    ? ""
    : (env[BOOT_DEADLINE_VARIABLE] ?? "");
  if (value === "") {
    return { problem: null, policy: DEFAULT_RESTART_POLICY };
  }
  const bootDeadlineMs = Number(value);
  if (!Number.isSafeInteger(bootDeadlineMs) || bootDeadlineMs <= 0) {
    return {
      problem: `${BOOT_DEADLINE_VARIABLE} must be a positive whole number of milliseconds, not "${value}"`,
    };
  }
  return {
    problem: null,
    policy: { ...DEFAULT_RESTART_POLICY, bootDeadlineMs },
  };
}

export function nextRestartAttempt(
  policy: RestartPolicy,
  previous: { attempt: number; readyForMs: number | null },
): number {
  if (
    previous.readyForMs !== null &&
    previous.readyForMs >= policy.stableAfterMs
  ) {
    return 0;
  }
  return previous.attempt + 1;
}

export function restartsExhausted(
  policy: RestartPolicy,
  attempt: number,
): boolean {
  return attempt >= policy.maxFailedStarts;
}

export function restartDelay(policy: RestartPolicy, attempt: number): number {
  if (attempt <= 0) {
    return 0;
  }
  return Math.min(policy.baseDelayMs * 2 ** (attempt - 1), policy.maxDelayMs);
}
