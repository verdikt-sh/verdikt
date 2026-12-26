import { setTimeout as sleep } from "node:timers/promises";

const REQUEST_TIMEOUT = 408;

const TOO_MANY_REQUESTS = 429;

const SERVER_ERROR = 500;

export const DEADLINE_MS = 8000;

const RETRY_DELAY_MS = 250;

const MAX_ATTEMPTS = 3;

const MAX_ERROR_LENGTH = 500;

const ANSWER = "answer from the bucket";

export interface BucketAnswer {
  ok: boolean;
  status: number;
  statusText: string;
  bytes: Uint8Array;
}

export interface BucketCallsOptions {
  bucket: string;
  deadlineMs?: number | undefined;
  retryDelayMs?: number | undefined;
  refusalIn: (answer: BucketAnswer) => string;
  isTemporary: (answer: BucketAnswer) => boolean;
}

export interface BucketRequest {
  intent: "read" | "write to";
  work: (call: BucketCall) => Promise<BucketAnswer>;
  accepts: (answer: BucketAnswer) => boolean;
}

export function isTemporaryStatus(status: number): boolean {
  return (
    status === REQUEST_TIMEOUT ||
    status === TOO_MANY_REQUESTS ||
    status >= SERVER_ERROR
  );
}

export function shortened(text: string): string {
  return text.slice(0, MAX_ERROR_LENGTH);
}

export async function answerOf(response: Response): Promise<BucketAnswer> {
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const reason =
    error.message === "" && "code" in error
      ? String(error.code)
      : error.message;
  return error.cause === undefined
    ? reason
    : `${reason}: ${reasonOf(error.cause)}`;
}

export function before<T>(deadline: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    deadline.addEventListener("abort", () => reject(deadline.reason), {
      once: true,
    });
    work.then(resolve, reject);
  });
}

async function waitBefore(deadline: AbortSignal, ms: number): Promise<void> {
  await sleep(ms, undefined, { signal: deadline }).catch(() => null);
}

class BucketCall {
  readonly #deadlineMs: number;

  readonly #deadline: AbortSignal;

  #awaited = ANSWER;

  public constructor(private readonly options: BucketCallsOptions) {
    this.#deadlineMs = options.deadlineMs ?? DEADLINE_MS;
    this.#deadline = AbortSignal.timeout(this.#deadlineMs);
  }

  public async first<T>(step: string, work: Promise<T>): Promise<T> {
    this.#awaited = step;
    const result = await before(this.#deadline, work);
    this.#awaited = ANSWER;
    return result;
  }

  public async ask(
    once: (deadline: AbortSignal) => Promise<BucketAnswer>,
  ): Promise<BucketAnswer> {
    const {
      isTemporary,
      refusalIn,
      retryDelayMs = RETRY_DELAY_MS,
    } = this.options;
    const deadline = this.#deadline;
    let failure: unknown = null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const answer = await once(deadline);
        if (attempt === MAX_ATTEMPTS || !isTemporary(answer)) {
          return answer;
        }
        failure = new Error(refusalIn(answer));
      } catch (error) {
        if (deadline.aborted) {
          throw failure ?? error;
        }
        if (attempt === MAX_ATTEMPTS) {
          throw error;
        }
        failure = error;
      }
      await waitBefore(deadline, retryDelayMs * 2 ** (attempt - 1));
      if (deadline.aborted) {
        throw failure;
      }
    }
  }

  public reasonOfFailure(error: unknown): string {
    if (this.#deadline.aborted) {
      const earlier =
        error === this.#deadline.reason
          ? ""
          : ` (before that: ${reasonOf(error)})`;
      return `no ${this.#awaited} within ${String(this.#deadlineMs)} ms${earlier}`;
    }
    return this.#awaited === ANSWER
      ? reasonOf(error)
      : `no ${this.#awaited}: ${reasonOf(error)}`;
  }
}

export class BucketCalls {
  public constructor(private readonly options: BucketCallsOptions) {}

  public problem(intent: BucketRequest["intent"]): string {
    return `the blob store cannot ${intent} the bucket ${this.options.bucket}`;
  }

  public async send({
    intent,
    work,
    accepts,
  }: BucketRequest): Promise<BucketAnswer> {
    const call = new BucketCall(this.options);
    let answer: BucketAnswer;
    try {
      answer = await work(call);
    } catch (error) {
      throw new Error(
        `${this.problem(intent)}: ${call.reasonOfFailure(error)}`,
        { cause: error },
      );
    }
    if (!accepts(answer)) {
      throw new Error(
        `${this.problem(intent)}: ${this.options.refusalIn(answer)}`,
      );
    }
    return answer;
  }
}
