import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  S3BlobStoreAdapter,
  type S3BlobStoreOptions,
} from "./s3-blob-store.adapter";

type Answer = (
  request: IncomingMessage,
  response: ServerResponse,
) => void | Promise<void>;

interface Asked {
  line: string;
  headers: IncomingMessage["headers"];
}

const BUCKET = "northwind";

const SECRET = "a-secret-nobody-reads";

const KEY = "an-org/ab/abcdef";

const BYTES = new TextEncoder().encode("# Plan\n");

const BLOB = { key: KEY, bytes: BYTES };

const CANNOT_READ = `the blob store cannot read the bucket ${BUCKET}: `;

const CANNOT_WRITE = `the blob store cannot write to the bucket ${BUCKET}: `;

function status(code: number, body: string | Uint8Array = ""): Answer {
  return (_request, response) => {
    response.writeHead(code).end(body);
  };
}

function refusal(httpStatus: number, code: string): Answer {
  return status(
    httpStatus,
    `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>What ${code} means.</Message><AWSAccessKeyId>a-key</AWSAccessKeyId><StringToSign>AWS4-HMAC-SHA256</StringToSign></Error>`,
  );
}

const cutsTheLine: Answer = (request) => {
  request.socket.destroy();
};

const staysSilent: Answer = () => {};

class BucketThatAnswers {
  public readonly asked: Asked[] = [];

  readonly #server: Server;

  readonly #answers: Answer[] = [];

  public constructor() {
    this.#server = createServer((request, response) => {
      this.asked.push({
        line: `${request.method ?? ""} ${request.url ?? ""}`,
        headers: request.headers,
      });
      request.resume().on("end", () => {
        const answer = this.#answers.shift() ?? status(501, "not expected");
        void answer(request, response);
      });
    });
  }

  public willAnswer(...answers: Answer[]): void {
    this.#answers.push(...answers);
  }

  public lines(): string[] {
    return this.asked.map(({ line }) => line);
  }

  public async start(): Promise<void> {
    this.#server.listen(0, "localhost");
    await once(this.#server, "listening");
  }

  public endpoint(): string {
    const address = this.#server.address();
    if (address === null || typeof address === "string") {
      throw new Error("the server listens on no port");
    }
    return `http://localhost:${String(address.port)}`;
  }

  public async stop(): Promise<void> {
    this.#server.closeAllConnections();
    this.#server.close();
    await once(this.#server, "close");
  }
}

describe("S3BlobStoreAdapter, whatever the bucket answers", () => {
  let bucket: BucketThatAnswers;

  beforeEach(async () => {
    bucket = new BucketThatAnswers();
    await bucket.start();
  });

  afterEach(async () => {
    await bucket.stop();
  });

  function storeWith(
    options: Partial<S3BlobStoreOptions> = {},
  ): S3BlobStoreAdapter {
    return new S3BlobStoreAdapter({
      endpoint: bucket.endpoint(),
      bucket: BUCKET,
      region: "auto",
      accessKeyId: "a-key",
      secretAccessKey: SECRET,
      retryDelayMs: 1,
      ...options,
    });
  }

  it("writes only where nothing is, and signs the hash of what it sends", async () => {
    bucket.willAnswer(status(200));

    await storeWith().put(BLOB);

    const [asked] = bucket.asked;
    expect(asked?.line).toBe(`PUT /${BUCKET}/${KEY}`);
    expect(asked?.headers).toMatchObject({
      "if-none-match": "*",
      "content-length": String(BYTES.length),
      "x-amz-content-sha256": createHash("sha256").update(BYTES).digest("hex"),
      authorization: expect.stringMatching(
        /^AWS4-HMAC-SHA256 Credential=a-key\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;if-none-match;x-amz-content-sha256;x-amz-date, /u,
      ),
    });
  });

  it.each([408, 429, 500, 503])(
    "writes a blob again after a %i",
    async (code) => {
      bucket.willAnswer(status(code), status(200));

      await storeWith().put(BLOB);

      expect(bucket.asked).toHaveLength(2);
    },
  );

  it("writes a blob again when another write was in the way, and holds it as kept once it is there", async () => {
    bucket.willAnswer(
      refusal(409, "ConditionalRequestConflict"),
      cutsTheLine,
      refusal(412, "PreconditionFailed"),
    );

    await expect(storeWith().put(BLOB)).resolves.toBeUndefined();
    expect(bucket.asked).toHaveLength(3);
  });

  it.each([
    [501, "NotImplemented"],
    [409, "ObjectLockedByBucketPolicy"],
    [403, "AccessDenied"],
  ])("does not insist after a %i %s", async (code, name) => {
    bucket.willAnswer(refusal(code, name));

    await expect(storeWith().put(BLOB)).rejects.toThrow(
      `${CANNOT_WRITE}${String(code)} ${name}`,
    );
    expect(bucket.asked).toHaveLength(1);
  });

  it("gives back at once a blob that quotes an error of the bucket", async () => {
    const quoted =
      "# Notes\n<Error><Code>ConditionalRequestConflict</Code></Error>\n";
    bucket.willAnswer(status(200, quoted));

    await expect(storeWith().get(KEY)).resolves.toEqual(
      new TextEncoder().encode(quoted),
    );
    expect(bucket.asked).toHaveLength(1);
  });

  it("gives up after three failures, with the provider's own words", async () => {
    bucket.willAnswer(
      status(503),
      status(503),
      refusal(503, "SlowDown"),
      status(200),
    );

    await expect(storeWith().put(BLOB)).rejects.toThrow(
      `${CANNOT_WRITE}503 SlowDown: What SlowDown means.`,
    );
    expect(bucket.asked).toHaveLength(3);
  });

  it("says why the bucket cannot be reached", async () => {
    const store = storeWith();
    await bucket.stop();

    const said = await store.ensureWritable().catch(String);
    await bucket.start();

    expect(said).toMatch(/cannot write to the bucket northwind: fetch failed/u);
    expect(said).toContain("ECONNREFUSED");
  });

  it("stops waiting at the deadline, and gives the last answer it had", async () => {
    bucket.willAnswer(status(503), staysSilent);

    await expect(storeWith({ deadlineMs: 200 }).get(KEY)).rejects.toThrow(
      `${CANNOT_READ}no answer from the bucket within 200 ms (before that: 503 Service Unavailable)`,
    );
  });

  it("stops waiting for a blob whose bytes never all arrive", async () => {
    bucket.willAnswer((_request, response) => {
      response.writeHead(200, { "content-length": "1000" });
      response.write("a start");
    });

    await expect(storeWith({ deadlineMs: 200 }).get(KEY)).rejects.toThrow(
      `${CANNOT_READ}no answer from the bucket within 200 ms`,
    );
  });

  it.each(["org/../other/ab", "./ab", ".."])(
    "refuses the key %j, which an address would turn into another one",
    async (key) => {
      await expect(storeWith().put({ key, bytes: BYTES })).rejects.toThrow(
        "a blob key has no . or .. segment",
      );
      expect(bucket.asked).toEqual([]);
    },
  );

  it("never follows a redirection, which would carry the blob elsewhere", async () => {
    bucket.willAnswer((_request, response) => {
      response
        .writeHead(307, { location: `${bucket.endpoint()}/elsewhere` })
        .end();
    });

    await expect(storeWith().put(BLOB)).rejects.toThrow(
      `${CANNOT_WRITE}307 Temporary Redirect. Check the endpoint and the region`,
    );
    expect(bucket.asked).toHaveLength(1);
  });

  it("asks a second time why a blob cannot be found, since HEAD does not say", async () => {
    bucket.willAnswer(
      status(200),
      status(404),
      refusal(404, "NoSuchKey"),
      status(404),
      refusal(404, "NoSuchBucket"),
    );
    const store = storeWith();

    await expect(store.has(KEY)).resolves.toBe(true);
    await expect(store.has(KEY)).resolves.toBe(false);
    await expect(store.has(KEY)).rejects.toThrow(
      `${CANNOT_READ}404 NoSuchBucket`,
    );
  });

  it("looks a blob up again after a failure that passes, without reading its bytes", async () => {
    bucket.willAnswer(status(503), status(200));

    await expect(storeWith().has(KEY)).resolves.toBe(true);
    expect(bucket.lines()).toEqual([
      `HEAD /${BUCKET}/${KEY}`,
      `HEAD /${BUCKET}/${KEY}`,
    ]);
  });

  it("gives both of its questions one deadline", async () => {
    bucket.willAnswer(status(404), staysSilent);

    await expect(storeWith({ deadlineMs: 200 }).has(KEY)).rejects.toThrow(
      `${CANNOT_READ}no answer from the bucket within 200 ms`,
    );
    expect(bucket.lines()).toEqual([
      `HEAD /${BUCKET}/${KEY}`,
      `GET /${BUCKET}/${KEY}`,
    ]);
  });

  it("holds a blob as missing only when the bucket says so", async () => {
    bucket.willAnswer(
      refusal(404, "NoSuchKey"),
      status(404, "<html>Not here</html>"),
    );
    const store = storeWith();

    await expect(store.get(KEY)).resolves.toBeNull();
    await expect(store.get(KEY)).rejects.toThrow(`${CANNOT_READ}404 <html>`);
  });

  it("never takes a page that is no list for an empty bucket", async () => {
    bucket.willAnswer(status(200, "<html>Sign in to the network</html>"));

    await expect(
      storeWith().list()[Symbol.asyncIterator]().next(),
    ).rejects.toThrow(`${CANNOT_READ}its answer is not the list of a bucket`);
  });

  it.each([
    {
      code: 404,
      name: "NoSuchBucket",
      advice: "an R2 bucket in a jurisdiction has its own",
    },
    {
      code: 403,
      name: "InvalidAccessKeyId",
      advice: "Use the access key ID",
    },
    {
      code: 403,
      name: "SignatureDoesNotMatch",
      advice: "Use the access key ID",
    },
    { code: 401, name: "Unauthorized", advice: "Use the access key ID" },
    { code: 403, name: "AccessDenied", advice: "Object Read & Write" },
    { code: 403, name: "RequestTimeTooSkewed", advice: "Check the clock" },
    {
      code: 409,
      name: "ObjectLockedByBucketPolicy",
      advice: "Remove the lock rule",
    },
    {
      code: 400,
      name: "AuthorizationHeaderMalformed",
      advice: "Check the endpoint and the region",
    },
    {
      code: 301,
      name: "PermanentRedirect",
      advice: "Check the endpoint and the region",
    },
  ])(
    "says what to do about a $code $name, and shows no key",
    async ({ code, name, advice }) => {
      bucket.willAnswer(refusal(code, name));

      const error: unknown = await storeWith()
        .get(KEY)
        .catch((thrown: unknown) => thrown);

      expect(String(error)).toContain(
        `${CANNOT_READ}${String(code)} ${name}. `,
      );
      expect(String(error)).toContain(advice);
      expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(
        new RegExp(`${SECRET}|a-key|AWS4`, "u"),
      );
    },
  );

  it("cuts short what a provider says at length", async () => {
    bucket.willAnswer(status(400, "<p>".repeat(5000)));

    const error: unknown = await storeWith()
      .get(KEY)
      .catch((thrown: unknown) => thrown);

    expect(String(error).length).toBeLessThan(700);
  });
});
