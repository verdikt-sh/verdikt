import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { GoogleAuth } from "google-auth-library";
import { z } from "zod";

import type {
  BlobInput,
  BlobStoreCapacity,
  BlobStorePort,
} from "./blob-store.port";

const GOOGLE_ENDPOINT = "https://storage.googleapis.com";

const WRITE_SCOPE = "https://www.googleapis.com/auth/devstorage.read_write";

const PROJECT_NOT_LOOKED_UP = "not-looked-up";

const NOT_FOUND = 404;

const ALREADY_KEPT = 412;

const REQUEST_TIMEOUT = 408;

const TOO_MANY_REQUESTS = 429;

const SERVER_ERROR = 500;

const MISSING_BUCKET = "The specified bucket does not exist.";

const DEADLINE_MS = 8000;

const RETRY_DELAY_MS = 250;

const MAX_ATTEMPTS = 3;

const MAX_ERROR_LENGTH = 500;

const DELETES_AT_ONCE = 10;

const LIST_PAGE_SIZE = 1000;

const PROBE_PREFIX = ".probe-";

const googleErrorSchema = z.object({
  error: z.object({ message: z.string() }),
});

const listedObjectsSchema = z.object({
  items: z.array(z.object({ name: z.string() })).default([]),
  nextPageToken: z.string().optional(),
});

export interface GcsBlobStoreOptions {
  bucket: string;
  endpoint?: string;
  accessToken?: () => Promise<string>;
  deadlineMs?: number;
  retryDelayMs?: number;
  listPageSize?: number;
}

interface GcsRequest {
  intent: "read" | "write to";
  method: "GET" | "POST" | "DELETE";
  path: string;
  body: Uint8Array | null;
  expects: number | null;
}

interface GcsAnswer {
  ok: boolean;
  status: number;
  statusText: string;
  bytes: Uint8Array;
}

interface GcsCall {
  token: string;
  deadline: AbortSignal;
}

type AwaitedStep = "access token" | "answer from the bucket";

function isTemporary(status: number): boolean {
  return (
    status === REQUEST_TIMEOUT ||
    status === TOO_MANY_REQUESTS ||
    status >= SERVER_ERROR
  );
}

function messageIn(body: string): string {
  try {
    return googleErrorSchema.parse(JSON.parse(body)).error.message;
  } catch {
    return body;
  }
}

function errorTextOf({ bytes, statusText }: GcsAnswer): string {
  const body = new TextDecoder().decode(bytes);
  return (messageIn(body).trim() || statusText).slice(0, MAX_ERROR_LENGTH);
}

function refusalIn(answer: GcsAnswer): string {
  return `${String(answer.status)} ${errorTextOf(answer)}`;
}

function isExpected(answer: GcsAnswer, expects: number | null): boolean {
  return (
    answer.ok ||
    (answer.status === expects && errorTextOf(answer) !== MISSING_BUCKET)
  );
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

function before<T>(deadline: AbortSignal, work: Promise<T>): Promise<T> {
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

function withoutKeyFileContent(error: unknown): unknown {
  return error instanceof SyntaxError || error instanceof RangeError
    ? new Error("the key file is damaged")
    : error;
}

function googleAuth(timeoutMs: number): GoogleAuth {
  return new GoogleAuth({
    scopes: [WRITE_SCOPE],
    projectId: PROJECT_NOT_LOOKED_UP,
    clientOptions: { transporterOptions: { timeout: timeoutMs } },
  });
}

function googleAccessToken(timeoutMs: number): () => Promise<string> {
  let auth = googleAuth(timeoutMs);
  return async () => {
    const asked = auth;
    const deadline = AbortSignal.timeout(timeoutMs);
    let token: string | null | undefined;
    try {
      token = await before(
        deadline,
        asked
          .getAccessToken()
          .catch((error: unknown) =>
            Promise.reject(withoutKeyFileContent(error)),
          ),
      );
    } catch (error) {
      if (deadline.aborted && auth === asked) {
        auth = googleAuth(timeoutMs);
      }
      throw error;
    }
    if (typeof token !== "string") {
      throw new Error("Google gave the server no access token");
    }
    return token;
  };
}

export class GcsBlobStoreAdapter implements BlobStorePort {
  readonly #bucket: string;

  readonly #endpoint: string;

  readonly #accessToken: () => Promise<string>;

  readonly #deadlineMs: number;

  readonly #retryDelayMs: number;

  readonly #listPageSize: number;

  public constructor(options: GcsBlobStoreOptions) {
    this.#bucket = options.bucket;
    this.#endpoint = options.endpoint ?? GOOGLE_ENDPOINT;
    this.#deadlineMs = options.deadlineMs ?? DEADLINE_MS;
    this.#accessToken =
      options.accessToken ?? googleAccessToken(this.#deadlineMs / 2);
    this.#retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
    this.#listPageSize = options.listPageSize ?? LIST_PAGE_SIZE;
  }

  public async put({ key, bytes }: BlobInput): Promise<void> {
    const query = new URLSearchParams({
      uploadType: "media",
      name: key,
      ifGenerationMatch: "0",
    });
    await this.send({
      intent: "write to",
      method: "POST",
      path: `/upload${this.objectsPath()}?${query.toString()}`,
      body: bytes,
      expects: ALREADY_KEPT,
    });
  }

  public async get(key: string): Promise<Uint8Array | null> {
    const { status, bytes } = await this.read(key, "alt=media");
    return status === NOT_FOUND ? null : bytes;
  }

  public async has(key: string): Promise<boolean> {
    const { status } = await this.read(key, "fields=name");
    return status !== NOT_FOUND;
  }

  public async delete(key: string): Promise<void> {
    await this.send({
      intent: "write to",
      method: "DELETE",
      body: null,
      path: this.objectPath(key),
      expects: NOT_FOUND,
    });
  }

  public async deletePrefix(prefix: string): Promise<void> {
    let pageToken: string | undefined;
    do {
      const page = await this.listUnder(`${prefix}/`, pageToken);
      for (let start = 0; start < page.items.length; start += DELETES_AT_ONCE) {
        const some = page.items.slice(start, start + DELETES_AT_ONCE);
        await Promise.all(some.map(({ name }) => this.delete(name)));
      }
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
  }

  public async ensureWritable(): Promise<void> {
    const probe = `${PROBE_PREFIX}${randomUUID()}`;
    await this.put({ key: probe, bytes: new Uint8Array() });
    await this.delete(probe);
  }

  public capacity(): Promise<BlobStoreCapacity | null> {
    return Promise.resolve(null);
  }

  public async *list(): AsyncIterable<string> {
    let pageToken: string | undefined;
    do {
      const page = await this.listUnder("", pageToken);
      for (const { name } of page.items) {
        if (!name.startsWith(PROBE_PREFIX)) {
          yield name;
        }
      }
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
  }

  private async listUnder(
    prefix: string,
    pageToken: string | undefined,
  ): Promise<z.infer<typeof listedObjectsSchema>> {
    const query = new URLSearchParams({
      prefix,
      fields: "items(name),nextPageToken",
      maxResults: String(this.#listPageSize),
    });
    if (pageToken !== undefined) {
      query.set("pageToken", pageToken);
    }
    const { bytes } = await this.send({
      intent: "read",
      method: "GET",
      body: null,
      path: `${this.objectsPath()}?${query.toString()}`,
      expects: null,
    });
    return listedObjectsSchema.parse(
      JSON.parse(new TextDecoder().decode(bytes)),
    );
  }

  private read(key: string, query: string): Promise<GcsAnswer> {
    return this.send({
      intent: "read",
      method: "GET",
      body: null,
      path: `${this.objectPath(key)}?${query}`,
      expects: NOT_FOUND,
    });
  }

  private objectsPath(): string {
    return `/storage/v1/b/${encodeURIComponent(this.#bucket)}/o`;
  }

  private objectPath(key: string): string {
    return `${this.objectsPath()}/${encodeURIComponent(key)}`;
  }

  private async send(request: GcsRequest): Promise<GcsAnswer> {
    const problem = `the blob store cannot ${request.intent} the bucket ${this.#bucket}`;
    const deadline = AbortSignal.timeout(this.#deadlineMs);
    let awaited: AwaitedStep = "access token";
    let answer: GcsAnswer;
    try {
      const token = await before(deadline, this.#accessToken());
      awaited = "answer from the bucket";
      answer = await this.ask(request, { token, deadline });
    } catch (error) {
      const reason = this.reasonOfFailure(error, { awaited, deadline });
      throw new Error(`${problem}: ${reason}`, { cause: error });
    }
    if (!isExpected(answer, request.expects)) {
      throw new Error(`${problem}: ${refusalIn(answer)}`);
    }
    return answer;
  }

  private reasonOfFailure(
    error: unknown,
    { awaited, deadline }: { awaited: AwaitedStep; deadline: AbortSignal },
  ): string {
    if (deadline.aborted) {
      const earlier =
        error === deadline.reason ? "" : ` (before that: ${reasonOf(error)})`;
      return `no ${awaited} within ${String(this.#deadlineMs)} ms${earlier}`;
    }
    return awaited === "access token"
      ? `no access token: ${reasonOf(error)}`
      : reasonOf(error);
  }

  private async ask(request: GcsRequest, call: GcsCall): Promise<GcsAnswer> {
    let failure: unknown = null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const answer = await this.fetchOnce(request, call);
        if (attempt === MAX_ATTEMPTS || !isTemporary(answer.status)) {
          return answer;
        }
        failure = new Error(refusalIn(answer));
      } catch (error) {
        if (call.deadline.aborted) {
          throw failure ?? error;
        }
        if (attempt === MAX_ATTEMPTS) {
          throw error;
        }
        failure = error;
      }
      await waitBefore(call.deadline, this.#retryDelayMs * 2 ** (attempt - 1));
      if (call.deadline.aborted) {
        throw failure;
      }
    }
  }

  private async fetchOnce(
    request: GcsRequest,
    { token, deadline }: GcsCall,
  ): Promise<GcsAnswer> {
    const response = await fetch(`${this.#endpoint}${request.path}`, {
      method: request.method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/octet-stream",
      },
      body: request.body,
      signal: deadline,
    });
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  }
}
