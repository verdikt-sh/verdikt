const BYTES_PER_SECOND = 64 * 1024;

const MS_PER_SECOND = 1_000;

const CEILING_MS = 290_000;

const SILENT_TURNS_MAX = 2;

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
  whileReading: (response: Response) => Response;
  lossOf: (error: unknown) => HttpLoss;
  end: () => void;
}

function transferMs(bytes: number): number {
  return Math.ceil((bytes / BYTES_PER_SECOND) * MS_PER_SECOND);
}

export function callTimeLimitMs(baseMs: number, sentBytes: number): number {
  return Math.max(baseMs, Math.min(baseMs + transferMs(sentBytes), CEILING_MS));
}

export function readTimeLimitMs(receivedBytes: number): number {
  return CEILING_MS + transferMs(receivedBytes);
}

export function callLimits(
  baseMs: number,
  { signal: stopped, sentBytes }: SendOptions = {},
): CallLimits {
  const outlasted = new AbortController();
  let timer = setTimeout(
    () => {
      outlasted.abort();
    },
    callTimeLimitMs(baseMs, sentBytes ?? 0),
  ).unref();
  const signal =
    stopped === undefined
      ? outlasted.signal
      : AbortSignal.any([outlasted.signal, stopped]);
  return {
    signal,
    whileReading: (response) => {
      if (response.body === null) {
        return response;
      }
      clearTimeout(timer);
      let silentTurns = 0;
      timer = setInterval(() => {
        silentTurns += 1;
        if (silentTurns === SILENT_TURNS_MAX) {
          outlasted.abort();
        }
      }, baseMs / SILENT_TURNS_MAX).unref();
      const startedAt = performance.now();
      let receivedBytes = 0;
      const heard = new TransformStream<
        Uint8Array<ArrayBuffer>,
        Uint8Array<ArrayBuffer>
      >({
        transform: (bytes, controller) => {
          silentTurns = 0;
          timer.refresh();
          receivedBytes += bytes.byteLength;
          if (performance.now() - startedAt > readTimeLimitMs(receivedBytes)) {
            outlasted.abort();
            return;
          }
          controller.enqueue(bytes);
        },
      });
      return new Response(response.body.pipeThrough(heard, { signal }), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    },
    lossOf: (error) => {
      if (stopped?.aborted === true) {
        return "stopped";
      }
      if (outlasted.signal.aborted) {
        return sentBytes === undefined ? "timeout" : "outlasted";
      }
      return error instanceof TypeError ? "network" : "unreadable";
    },
    end: () => {
      clearTimeout(timer);
    },
  };
}
