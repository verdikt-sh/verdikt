import type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";
import type { PtyExitFrame } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";

const HANG_UP = "SIGHUP";

export function exitFrameOf(
  { code, signal }: ProcessExit,
  { wasStopped }: { wasStopped: boolean },
): PtyExitFrame {
  return wasStopped
    ? { exit: { code: null, signal: signal ?? HANG_UP } }
    : { exit: { code, signal } };
}
