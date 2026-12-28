export interface RunningProgram {
  id: string;
  exited: Promise<{ code: number | null }>;
}

export interface LimitedRunOptions {
  timeoutMs: number;
  reap: (id: string) => Promise<unknown>;
  finish: () => Promise<void>;
}

export interface LimitedRunEnd {
  exitCode: number | null;
  timedOut: boolean;
}

export interface LimitedRun {
  cancel(): Promise<void>;
  ended: Promise<LimitedRunEnd>;
}

export function limitedRun(
  { id, exited }: RunningProgram,
  { timeoutMs, reap, finish }: LimitedRunOptions,
): LimitedRun {
  const run = { timedOut: false };
  const timer = setTimeout(() => {
    run.timedOut = true;
    void reap(id);
  }, timeoutMs);
  timer.unref();
  const ended = exited.then(async ({ code }): Promise<LimitedRunEnd> => {
    clearTimeout(timer);
    await finish();
    return { exitCode: code, timedOut: run.timedOut };
  });
  return {
    ended,
    cancel: async () => {
      await reap(id);
      await ended;
    },
  };
}
