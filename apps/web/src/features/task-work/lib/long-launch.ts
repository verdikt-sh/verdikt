import type { ScriptRun } from "@repo/sdk";

const LONG_LAUNCH_MS = 10 * 60_000;

export function isLongLaunch({ script, state }: ScriptRun, now: Date): boolean {
  return (
    script === "launch" &&
    state.status === "running" &&
    state.runningSince !== null &&
    now.getTime() - Date.parse(state.runningSince) >= LONG_LAUNCH_MS
  );
}
