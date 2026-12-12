import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GcsBlobStoreAdapter,
  type GcsBlobStoreOptions,
} from "./gcs-blob-store.adapter";

type Answer = (request: IncomingMessage, response: ServerResponse) => void;

const BUCKET = "northwind-blobs";

const TOKEN = "a-token-of-the-service-account";

const KEY = "an-org/ab/abcdef";

const BYTES = new TextEncoder().encode("# Plan\n");

const NO_BUCKET = "The specified bucket does not exist.";

const BLOB = { key: KEY, bytes: BYTES };

function status(code: number, body: string | Uint8Array = ""): Answer {
  return (_request, response) => {
    response.writeHead(code).end(body);
  };
}

function refusal(code: number, message: string): Answer {
  return status(code, JSON.stringify({ error: { code, message } }));
}

const cutsTheLine: Answer = (request) => {
  request.socket.destroy();
};

const staysSilent: Answer = () => {};

const stopsInTheBody: Answer = (_request, response) => {
  response.writeHead(200, { "content-length": "100" });
  response.write("# Pl");
};

class GoogleThatAnswers {
  readonly #server: Server;

  readonly #answers: Answer[] = [];

  readonly #asked: string[] = [];

  #received = 0;

  public constructor() {
    this.#server = createServer((request, response) => {
      this.#received += 1;
      this.#asked.push(`${request.method ?? ""} ${request.url ?? ""}`);
      request.resume().on("end", () => {
        const answer = this.#answers.shift() ?? status(501, "not expected");
        answer(request, response);
      });
    });
  }

  public received(): number {
    return this.#received;
  }

  public asked(): string[] {
    return [...this.#asked];
  }

  public willAnswer(...answers: Answer[]): void {
    this.#answers.push(...answers);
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
    if (!this.#server.listening) {
      return;
    }
    this.#server.closeAllConnections();
    this.#server.close();
    await once(this.#server, "close");
  }
}

async function withCredentials(
  act: (folder: string) => Promise<void>,
): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "verdikt-gcs-"));
  vi.stubEnv("CLOUDSDK_CONFIG", folder);
  try {
    await act(folder);
  } finally {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  }
}

describe("GcsBlobStoreAdapter, when Google does not answer as it should", () => {
  let google: GoogleThatAnswers;

  beforeEach(async () => {
    google = new GoogleThatAnswers();
    await google.start();
  });

  afterEach(async () => {
    await google.stop();
  });

  function storeWith(
    options: Partial<GcsBlobStoreOptions> = {},
  ): GcsBlobStoreAdapter {
    return new GcsBlobStoreAdapter({
      bucket: BUCKET,
      endpoint: google.endpoint(),
      accessToken: () => Promise.resolve(TOKEN),
      retryDelayMs: 1,
      ...options,
    });
  }

  it.each([408, 429, 500, 503])(
    "writes a blob again after a %i",
    async (code) => {
      google.willAnswer(status(code), status(200));

      await storeWith().put(BLOB);

      expect(google.received()).toBe(2);
    },
  );

  it("reads a blob again after a 503", async () => {
    google.willAnswer(status(503), status(503), status(200, BYTES));

    await expect(storeWith().get(KEY)).resolves.toEqual(BYTES);
  });

  it("reads a blob again when the line is cut, even within the blob", async () => {
    google.willAnswer(
      cutsTheLine,
      (request, response) => {
        response.writeHead(200, { "content-length": "100" });
        response.write("# Pl", () => request.socket.destroy());
      },
      status(200, BYTES),
    );

    await expect(storeWith().get(KEY)).resolves.toEqual(BYTES);
  });

  it("holds a blob as kept when the answer to its first upload was lost", async () => {
    google.willAnswer(
      cutsTheLine,
      refusal(
        412,
        "At least one of the pre-conditions you specified did not hold.",
      ),
    );

    await expect(storeWith().put(BLOB)).resolves.toBeUndefined();
    expect(google.received()).toBe(2);
  });

  it("gives up after three failures, with Google's own error", async () => {
    google.willAnswer(
      status(503),
      status(503),
      refusal(503, "We encountered an internal error."),
      status(200),
    );

    await expect(storeWith().put(BLOB)).rejects.toThrow(
      `the blob store cannot write to the bucket ${BUCKET}: 503 We encountered an internal error.`,
    );
    expect(google.received()).toBe(3);
  });

  it("waits twice as long before its third attempt as before its second", async () => {
    const at: number[] = [];
    const fails: Answer = (_request, response) => {
      at.push(performance.now());
      response.writeHead(503).end();
    };
    google.willAnswer(fails, fails, fails);

    await expect(storeWith({ retryDelayMs: 60 }).get(KEY)).rejects.toThrow(
      "503",
    );

    expect((at[1] ?? 0) - (at[0] ?? 0)).toBeGreaterThanOrEqual(50);
    expect((at[2] ?? 0) - (at[1] ?? 0)).toBeGreaterThanOrEqual(110);
  });

  it("says why when Google cannot be reached", async () => {
    const store = storeWith();
    await google.stop();

    await expect(store.get(KEY)).rejects.toThrow(
      /^the blob store cannot read the bucket northwind-blobs: fetch failed: .*ECONNREFUSED/,
    );
  });

  it("does not insist when Google refuses, and gives its error", async () => {
    google.willAnswer(
      refusal(403, "verdikt@example.com does not have storage.objects.create"),
    );

    await expect(storeWith().put(BLOB)).rejects.toThrow(
      `the blob store cannot write to the bucket ${BUCKET}: 403 verdikt@example.com does not have storage.objects.create`,
    );
    expect(google.received()).toBe(1);
  });

  it.each([
    {
      name: "is plain text",
      body: "Invalid Credentials",
      said: "401 Invalid Credentials",
    },
    {
      name: "holds no message",
      body: '{"error":"denied"}',
      said: '401 {"error":"denied"}',
    },
    { name: "is empty", body: "", said: "401 Unauthorized" },
    { name: "is a whole page", body: "<p>".repeat(5000), said: "401 <p><p>" },
  ])("gives what it can of an error that $name", async ({ body, said }) => {
    google.willAnswer(status(401, body));

    const error: unknown = await storeWith()
      .get(KEY)
      .catch((thrown: unknown) => thrown);

    expect(String(error)).toContain(
      `the blob store cannot read the bucket ${BUCKET}: ${said}`,
    );
    expect(String(error).length).toBeLessThan(700);
  });

  it("holds a blob as missing when Google has no such object", async () => {
    const missing = `No such object: ${BUCKET}/${KEY}`;
    google.willAnswer(
      status(404, missing),
      refusal(404, missing),
      status(200),
      refusal(404, missing),
    );
    const store = storeWith();

    await expect(store.get(KEY)).resolves.toBeNull();
    await expect(store.has(KEY)).resolves.toBe(false);
    await expect(store.ensureWritable()).resolves.toBeUndefined();
  });

  it("never holds a blob as missing when the bucket itself is", async () => {
    google.willAnswer(
      status(404, NO_BUCKET),
      refusal(404, NO_BUCKET),
      refusal(404, NO_BUCKET),
      status(200),
      refusal(404, NO_BUCKET),
    );
    const store = storeWith();
    const cannotRead = `the blob store cannot read the bucket ${BUCKET}: 404 ${NO_BUCKET}`;
    const cannotWrite = `the blob store cannot write to the bucket ${BUCKET}: 404 ${NO_BUCKET}`;

    await expect(store.get(KEY)).rejects.toThrow(cannotRead);
    await expect(store.has(KEY)).rejects.toThrow(cannotRead);
    await expect(store.put(BLOB)).rejects.toThrow(cannotWrite);
    await expect(store.ensureWritable()).rejects.toThrow(cannotWrite);
    expect(google.received()).toBe(5);
  });

  it("deletes a blob Google no longer has, but not in a bucket that is missing", async () => {
    google.willAnswer(
      status(204),
      refusal(404, `No such object: ${BUCKET}/${KEY}`),
      refusal(404, NO_BUCKET),
    );
    const store = storeWith();

    await expect(store.delete(KEY)).resolves.toBeUndefined();
    await expect(store.delete(KEY)).resolves.toBeUndefined();
    await expect(store.delete(KEY)).rejects.toThrow(
      `the blob store cannot write to the bucket ${BUCKET}: 404 ${NO_BUCKET}`,
    );
    expect(google.asked()[0]).toBe(
      `DELETE /storage/v1/b/${BUCKET}/o/${encodeURIComponent(KEY)}`,
    );
  });

  it("deletes every object under a prefix, page after page, even one already gone", async () => {
    const listed = (names: string[], nextPageToken?: string): Answer =>
      status(
        200,
        JSON.stringify({
          items: names.map((name) => ({ name })),
          nextPageToken,
        }),
      );
    google.willAnswer(
      listed(["copies/a/0", "copies/a/1"], "the-next-page"),
      status(204),
      refusal(404, "No such object: copies/a/1"),
      listed(["copies/a/b/2"]),
      status(204),
    );

    await expect(storeWith().deletePrefix("copies/a")).resolves.toBeUndefined();

    const asked = google.asked();
    expect(asked[0]).toMatch(
      new RegExp(
        `^GET /storage/v1/b/${BUCKET}/o\\?.*prefix=copies%2Fa%2F(&|$)`,
        "u",
      ),
    );
    expect(asked[3]).toContain("pageToken=the-next-page");
    expect(
      asked.filter((line) => line.startsWith("DELETE")).toSorted(),
    ).toEqual([
      `DELETE /storage/v1/b/${BUCKET}/o/${encodeURIComponent("copies/a/0")}`,
      `DELETE /storage/v1/b/${BUCKET}/o/${encodeURIComponent("copies/a/1")}`,
      `DELETE /storage/v1/b/${BUCKET}/o/${encodeURIComponent("copies/a/b/2")}`,
    ]);
  });

  it("deletes nothing under a prefix of a bucket that is missing, and says so", async () => {
    google.willAnswer(refusal(404, NO_BUCKET));

    await expect(storeWith().deletePrefix("copies/a")).rejects.toThrow(
      `the blob store cannot read the bucket ${BUCKET}: 404 ${NO_BUCKET}`,
    );
    expect(google.received()).toBe(1);
  });

  it("knows no capacity, and asks Google nothing for it", async () => {
    await expect(storeWith().capacity()).resolves.toBeNull();
    expect(google.received()).toBe(0);
  });

  it.each([
    ["answers nothing", staysSilent],
    ["stops within the blob", stopsInTheBody],
  ])("gives up at its deadline when Google %s", async (_name, answer) => {
    google.willAnswer(answer);

    await expect(storeWith({ deadlineMs: 100 }).get(KEY)).rejects.toThrow(
      `the blob store cannot read the bucket ${BUCKET}: no answer from the bucket within 100 ms`,
    );
    expect(google.received()).toBe(1);
  });

  it("counts the wait between two attempts in its deadline", async () => {
    google.willAnswer(status(503), status(200, BYTES));

    await expect(
      storeWith({ deadlineMs: 100, retryDelayMs: 600_000 }).get(KEY),
    ).rejects.toThrow(
      "no answer from the bucket within 100 ms (before that: 503 Service Unavailable)",
    );
    expect(google.received()).toBe(1);
  });

  it("gives up at its deadline when the access token never comes, and sends nothing once it does", async () => {
    const late = Promise.withResolvers<string>();
    const store = storeWith({
      deadlineMs: 50,
      accessToken: () => late.promise,
    });

    await expect(store.put(BLOB)).rejects.toThrow(
      `the blob store cannot write to the bucket ${BUCKET}: no access token within 50 ms`,
    );
    late.resolve(TOKEN);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(google.received()).toBe(0);
  });

  it("gives the error of an access token it cannot get", async () => {
    await expect(
      storeWith({
        accessToken: () =>
          Promise.reject(new Error("no key file", { cause: "ENOENT" })),
      }).put(BLOB),
    ).rejects.toThrow(
      `the blob store cannot write to the bucket ${BUCKET}: no access token: no key file: ENOENT`,
    );
    expect(google.received()).toBe(0);
  });

  it("says what Google last answered when the deadline ends the attempts", async () => {
    google.willAnswer(refusal(503, "We are overloaded."), staysSilent);

    await expect(storeWith({ deadlineMs: 200 }).get(KEY)).rejects.toThrow(
      `the blob store cannot read the bucket ${BUCKET}: no answer from the bucket within 200 ms (before that: 503 We are overloaded.)`,
    );
  });

  it("says what cut the line last when the deadline ends the attempts", async () => {
    google.willAnswer(cutsTheLine, staysSilent);

    const error: unknown = await storeWith({ deadlineMs: 200 })
      .get(KEY)
      .catch((thrown: unknown) => thrown);

    expect(error).toMatchObject({
      message: expect.stringContaining("(before that: fetch failed: "),
      cause: expect.objectContaining({ message: "fetch failed" }),
    });
  });

  it("asks for an access token again once a request for one hung, then keeps it", async () => {
    await withCredentials(async () => {
      vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", "");
      vi.stubEnv("GOOGLE_CLOUD_PROJECT", "");
      vi.stubEnv("GCLOUD_PROJECT", "");
      vi.stubEnv("METADATA_SERVER_DETECTION", "assume-present");
      vi.stubEnv("K_SERVICE", "verdikt");
      vi.stubEnv("GCE_METADATA_HOST", new URL(google.endpoint()).host);
      google.willAnswer(
        staysSilent,
        (_request, response) => {
          response.writeHead(200, { "metadata-flavor": "Google" });
          response.end(
            JSON.stringify({ access_token: TOKEN, expires_in: 3600 }),
          );
        },
        status(200, BYTES),
        status(200),
      );
      const store = new GcsBlobStoreAdapter({
        bucket: BUCKET,
        endpoint: google.endpoint(),
        deadlineMs: 1000,
      });

      await expect(store.get(KEY)).rejects.toThrow(
        `the blob store cannot read the bucket ${BUCKET}: no access token`,
      );
      await expect(store.get(KEY)).resolves.toEqual(BYTES);
      await new Promise((resolve) => setTimeout(resolve, 600));
      await expect(store.has(KEY)).resolves.toBe(true);
    });
  });

  it("gets an access token without waiting for a slow gcloud command", async () => {
    await withCredentials(async (folder) => {
      await writeFile(join(folder, "gcloud"), "#!/bin/sh\nexec sleep 3\n", {
        mode: 0o755,
      });
      vi.stubEnv("PATH", `${folder}:${process.env.PATH ?? ""}`);
      vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", "");
      vi.stubEnv("GOOGLE_CLOUD_PROJECT", "");
      vi.stubEnv("GCLOUD_PROJECT", "");
      vi.stubEnv("METADATA_SERVER_DETECTION", "assume-present");
      vi.stubEnv("K_SERVICE", "verdikt");
      vi.stubEnv("GCE_METADATA_HOST", new URL(google.endpoint()).host);
      google.willAnswer(
        (_request, response) => {
          response.writeHead(200, { "metadata-flavor": "Google" });
          response.end(
            JSON.stringify({ access_token: TOKEN, expires_in: 3600 }),
          );
        },
        status(200, BYTES),
      );
      const store = new GcsBlobStoreAdapter({
        bucket: BUCKET,
        endpoint: google.endpoint(),
        deadlineMs: 2000,
      });

      await expect(store.get(KEY)).resolves.toEqual(BYTES);
    });
  });

  it.each([
    ["is not JSON", "PRIVATE"],
    [
      "names an account it cannot use",
      JSON.stringify({
        type: "impersonated_service_account",
        source_credentials: {
          type: "authorized_user",
          client_id: "id",
          client_secret: "secret",
          refresh_token: "token",
        },
        service_account_impersonation_url: "PRIVATE",
      }),
    ],
  ])("shows nothing of a key file that %s", async (_name, content) => {
    await withCredentials(async (folder) => {
      const keyFile = join(folder, "key.json");
      await writeFile(keyFile, content);
      vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", keyFile);
      const store = new GcsBlobStoreAdapter({
        bucket: BUCKET,
        endpoint: google.endpoint(),
      });

      const error: unknown = await store
        .put(BLOB)
        .catch((thrown: unknown) => thrown);

      expect(String(error)).toContain(
        `the blob store cannot write to the bucket ${BUCKET}: no access token: the key file is damaged`,
      );
      expect(inspect(error, { depth: null, showHidden: true })).not.toContain(
        "PRIVATE",
      );
    });
  });

  it("tries again without being told how long to wait", async () => {
    google.willAnswer(status(503), status(200, BYTES));
    const store = new GcsBlobStoreAdapter({
      bucket: BUCKET,
      endpoint: google.endpoint(),
      accessToken: () => Promise.resolve(TOKEN),
    });

    await expect(store.get(KEY)).resolves.toEqual(BYTES);
  });
});
