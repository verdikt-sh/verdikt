const BYTES_PER_SECOND = 64 * 1024;

const MS_PER_SECOND = 1_000;

const CEILING_MS = 290_000;

export type HttpLoss =
  | "network"
  | "timeout"
  | "outlasted"
  | "stopped"
  | "unreadable"
  | "not-the-server";

export interface SendOptions {
  signal?: AbortSignal | undefined;
  sentBytes?: number | undefined;
}

export interface CallLimits {
  signal: AbortSignal;
  lossOf: (error: unknown) => HttpLoss;
}

export function callTimeLimitMs(baseMs: number, sentBytes: number): number {
  const sending = Math.ceil((sentBytes / BYTES_PER_SECOND) * MS_PER_SECOND);
  return Math.max(baseMs, Math.min(baseMs + sending, CEILING_MS));
}

export function callLimits(
  baseMs: number,
  { signal: stopped, sentBytes }: SendOptions = {},
): CallLimits {
  const outlasted = AbortSignal.timeout(
    callTimeLimitMs(baseMs, sentBytes ?? 0),
  );
  return {
    signal:
      stopped === undefined ? outlasted : AbortSignal.any([outlasted, stopped]),
    lossOf: (error) => {
      if (stopped?.aborted === true) {
        return "stopped";
      }
      if (outlasted.aborted) {
        return sentBytes === undefined ? "timeout" : "outlasted";
      }
      return error instanceof TypeError ? "network" : "unreadable";
    },
  };
}
