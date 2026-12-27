import { createHash } from "node:crypto";

import { AwsV4Signer } from "aws4fetch";

import type {
  BlobInput,
  BlobStoreCapacity,
  BlobStorePort,
} from "./blob-store.port";
import { blobKeysIn, checkWritable, deleteEach } from "./bucket-blobs";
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

const LIST_PAGE_SIZE = 1000;

const NO_BODY = { headers: {}, body: null };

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
  headers: Record<string, string>;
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
      request: {
        method: "PUT",
        url: this.urlOf(key),
        headers: {
          "content-type": "application/octet-stream",
          "if-none-match": "*",
        },
        body: bytes,
      },
      accepts: ({ ok, status }) => ok || status === ALREADY_KEPT,
    });
  }

  public async get(key: string): Promise<Uint8Array | null> {
    const answer = await this.send({
      intent: "read",
      request: { method: "GET", url: this.urlOf(key), ...NO_BODY },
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
            { method: "HEAD", url, ...NO_BODY },
            deadline,
          );
          return head.ok || isTemporary(head)
            ? head
            : this.fetchOnce({ method: "GET", url, ...NO_BODY }, deadline);
        }),
      accepts: isDoneOrMissing,
    });
    return ok;
  }

  public async delete(key: string): Promise<void> {
    await this.send({
      intent: "write to",
      request: { method: "DELETE", url: this.urlOf(key), ...NO_BODY },
      accepts: isDoneOrMissing,
    });
  }

  public deletePrefix(prefix: string): Promise<void> {
    return deleteEach(this.pagesUnder(`${prefix}/`), this);
  }

  public ensureWritable(): Promise<void> {
    return checkWritable(this);
  }

  public capacity(): Promise<BlobStoreCapacity | null> {
    return Promise.resolve(null);
  }

  public list(): AsyncIterable<string> {
    return blobKeysIn(this.pagesUnder(""));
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
        ...NO_BODY,
      },
      accepts: ({ ok }) => ok,
    });
    const page = listPageIn(new TextDecoder().decode(bytes));
    if (page === null) {
      throw new Error(
        `${this.#calls.problem("read")}: its answer is not the list of a bucket. Check that the endpoint is the address of the S3 API.`,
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
    { method, url, headers, body }: S3Request,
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
        ...headers,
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
