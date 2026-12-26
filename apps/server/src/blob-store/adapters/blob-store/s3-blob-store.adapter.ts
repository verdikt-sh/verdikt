import { createHash, randomUUID } from "node:crypto";

import { AwsV4Signer } from "aws4fetch";

import type {
  BlobInput,
  BlobStoreCapacity,
  BlobStorePort,
} from "./blob-store.port";
import {
  answerOf,
  type BucketAnswer,
  BucketCalls,
  type BucketRequest,
  isTemporaryStatus,
} from "./bucket-calls";
import { s3ErrorIn, s3RefusalIn } from "./s3-refusals";
import { listPageIn, type S3ListPage } from "./s3-xml";

const CONFLICT = 409;

const ALREADY_KEPT = 412;

const NOT_IMPLEMENTED = 501;

const DELETES_AT_ONCE = 10;

const LIST_PAGE_SIZE = 1000;

const PROBE_PREFIX = ".probe-";

const WRITE_ONCE = {
  "content-type": "application/octet-stream",
  "if-none-match": "*",
};

export interface S3BlobStoreOptions {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  deadlineMs?: number;
  retryDelayMs?: number;
  listPageSize?: number;
}

interface S3Request {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  url: string;
  body: Uint8Array | null;
}

function isTemporary(answer: BucketAnswer): boolean {
  return (
    (isTemporaryStatus(answer.status) && answer.status !== NOT_IMPLEMENTED) ||
    (answer.status === CONFLICT &&
      s3ErrorIn(answer)?.code === "ConditionalRequestConflict")
  );
}

function isDoneOrMissing(answer: BucketAnswer): boolean {
  return answer.ok || s3ErrorIn(answer)?.code === "NoSuchKey";
}

export class S3BlobStoreAdapter implements BlobStorePort {
  readonly #options: S3BlobStoreOptions;

  readonly #url: string;

  readonly #calls: BucketCalls;

  readonly #signingKeys = new Map<string, ArrayBuffer>();

  public constructor(options: S3BlobStoreOptions) {
    this.#options = options;
    this.#url = `${options.endpoint}/${encodeURIComponent(options.bucket)}`;
    this.#calls = new BucketCalls({
      bucket: options.bucket,
      deadlineMs: options.deadlineMs,
      retryDelayMs: options.retryDelayMs,
      refusalIn: s3RefusalIn,
      isTemporary,
    });
  }

  public async put({ key, bytes }: BlobInput): Promise<void> {
    await this.send({
      intent: "write to",
      request: { method: "PUT", url: this.urlOf(key), body: bytes },
      accepts: ({ ok, status }) => ok || status === ALREADY_KEPT,
    });
  }

  public async get(key: string): Promise<Uint8Array | null> {
    const answer = await this.send({
      intent: "read",
      request: { method: "GET", url: this.urlOf(key), body: null },
      accepts: isDoneOrMissing,
    });
    return answer.ok ? answer.bytes : null;
  }

  public async has(key: string): Promise<boolean> {
    const url = this.urlOf(key);
    const { ok } = await this.#calls.send({
      intent: "read",
      work: (call) =>
        call.ask(async (deadline) => {
          const head = await this.fetchOnce(
            { method: "HEAD", url, body: null },
            deadline,
          );
          return head.ok
            ? head
            : this.fetchOnce({ method: "GET", url, body: null }, deadline);
        }),
      accepts: isDoneOrMissing,
    });
    return ok;
  }

  public async delete(key: string): Promise<void> {
    await this.send({
      intent: "write to",
      request: { method: "DELETE", url: this.urlOf(key), body: null },
      accepts: isDoneOrMissing,
    });
  }

  public async deletePrefix(prefix: string): Promise<void> {
    for await (const keys of this.pagesUnder(`${prefix}/`)) {
      for (let start = 0; start < keys.length; start += DELETES_AT_ONCE) {
        const some = keys.slice(start, start + DELETES_AT_ONCE);
        await Promise.all(some.map((key) => this.delete(key)));
      }
    }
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
    for await (const keys of this.pagesUnder("")) {
      yield* keys.filter((key) => !key.startsWith(PROBE_PREFIX));
    }
  }

  private async *pagesUnder(prefix: string): AsyncIterable<string[]> {
    let nextPage: string | null = null;
    do {
      const page: S3ListPage = await this.pageUnder(prefix, nextPage);
      yield page.keys;
      nextPage = page.nextPage;
    } while (nextPage !== null);
  }

  private async pageUnder(
    prefix: string,
    from: string | null,
  ): Promise<S3ListPage> {
    const query = new URLSearchParams({
      "list-type": "2",
      "max-keys": String(this.#options.listPageSize ?? LIST_PAGE_SIZE),
      prefix,
    });
    if (from !== null) {
      query.set("continuation-token", from);
    }
    const { bytes } = await this.send({
      intent: "read",
      request: {
        method: "GET",
        url: `${this.#url}/?${query.toString()}`,
        body: null,
      },
      accepts: ({ ok }) => ok,
    });
    const page = listPageIn(new TextDecoder().decode(bytes));
    if (page === null) {
      throw new Error(
        `${this.#calls.problem("read")}: its answer is not a list of objects. Check that the endpoint is the address of the S3 API.`,
      );
    }
    return page;
  }

  private urlOf(key: string): string {
    const segments = key.split("/");
    if (segments.some((segment) => segment === "." || segment === "..")) {
      throw new Error("a blob key has no . or .. segment");
    }
    return `${this.#url}/${segments.map(encodeURIComponent).join("/")}`;
  }

  private send({
    intent,
    request,
    accepts,
  }: {
    intent: BucketRequest["intent"];
    request: S3Request;
    accepts: BucketRequest["accepts"];
  }): Promise<BucketAnswer> {
    return this.#calls.send({
      intent,
      work: (call) => call.ask((deadline) => this.fetchOnce(request, deadline)),
      accepts,
    });
  }

  private async fetchOnce(
    { method, url, body }: S3Request,
    deadline: AbortSignal,
  ): Promise<BucketAnswer> {
    const { accessKeyId, secretAccessKey, region } = this.#options;
    const signed = await new AwsV4Signer({
      service: "s3",
      region,
      accessKeyId,
      secretAccessKey,
      cache: this.#signingKeys,
      method,
      url,
      headers: {
        ...(body === null ? {} : WRITE_ONCE),
        "x-amz-content-sha256": createHash("sha256")
          .update(body ?? "")
          .digest("hex"),
      },
    }).sign();
    return answerOf(
      await fetch(signed.url, {
        method,
        headers: signed.headers,
        body,
        redirect: "manual",
        signal: deadline,
      }),
    );
  }
}
