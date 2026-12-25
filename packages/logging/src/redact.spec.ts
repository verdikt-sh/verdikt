import { createPinoLogger } from "@repo/logging/logger";
import {
  isSecretKey,
  keptLength,
  REDACTED,
  redact,
  redactFields,
  redactText,
} from "@repo/logging/redact";
import { describe, expect, it } from "vitest";

describe("isSecretKey", () => {
  it.each([
    "password",
    "Password",
    "newPassword",
    "passwordHash",
    "passwd",
    "secret",
    "clientSecret",
    "CLIENT_SECRET",
    "token",
    "accessToken",
    "refresh_token",
    "apiKey",
    "api_key",
    "x-api-key",
    "authorization",
    "Proxy-Authorization",
    "cookie",
    "set-cookie",
    "Set-Cookie",
    "connectionString",
    "connection_string",
    "databaseUrl",
    "DATABASE_URL",
    "privateKey",
    "credentials",
    "sentryDsn",
  ])("treats %s as a secret", (key) => {
    expect(isSecretKey(key)).toBe(true);
  });

  it.each([
    "user",
    "email",
    "statusCode",
    "inputTokens",
    "tokens",
    "route",
    "url",
    "host",
  ])("leaves %s alone", (key) => {
    expect(isSecretKey(key)).toBe(false);
  });
});

describe("redactText", () => {
  it("hides the password inside a URL and keeps the user and host", () => {
    expect(
      redactText("connect failed: postgres://app:s3cr3t@db.local:5432/verdikt"),
    ).toBe(`connect failed: postgres://app:${REDACTED}@db.local:5432/verdikt`);
  });

  it("hides a password with no user", () => {
    expect(redactText("redis://:hunter2@cache:6379")).toBe(
      `redis://:${REDACTED}@cache:6379`,
    );
  });

  it("hides secrets passed as key=value", () => {
    expect(
      redactText(
        "https://api.example.com/v1?api_key=abc123&page=2 host=db password='p w' sslmode=require",
      ),
    ).toBe(
      `https://api.example.com/v1?api_key=${REDACTED}&page=2 host=db password=${REDACTED} sslmode=require`,
    );
  });

  it("leaves text without credentials untouched", () => {
    const text = "GET https://example.com/a@b user@example.com tokens=12";

    expect(redactText(text)).toBe(text);
  });
});

describe("redact", () => {
  it("hides secret keys at any depth, whatever their case", () => {
    expect(
      redact({
        user: "ada",
        request: {
          headers: {
            Authorization: "Bearer t",
            "Set-Cookie": ["sid=1"],
            accept: "json",
          },
          body: { nested: [{ apiKey: "k", count: 2 }] },
        },
        config: { DATABASE_URL: "postgres://u:p@h/db" },
      }),
    ).toEqual({
      user: "ada",
      request: {
        headers: {
          Authorization: REDACTED,
          "Set-Cookie": REDACTED,
          accept: "json",
        },
        body: { nested: [{ apiKey: REDACTED, count: 2 }] },
      },
      config: { DATABASE_URL: REDACTED },
    });
  });

  it("keeps a missing secret visible as missing", () => {
    expect(redact({ token: null, password: undefined })).toEqual({
      token: null,
      password: undefined,
    });
  });

  it("hides credentials inside string values", () => {
    expect(redact({ target: "mysql://root:toor@localhost/app" })).toEqual({
      target: `mysql://root:${REDACTED}@localhost/app`,
    });
  });

  it("never mutates its input", () => {
    const input = { password: "hunter2", list: [{ token: "t" }] };

    redact(input);

    expect(input).toEqual({ password: "hunter2", list: [{ token: "t" }] });
  });

  it("copes with cycles", () => {
    const input: Record<string, unknown> = { password: "x" };
    input.self = input;

    const output = redact(input);

    expect(output).toMatchObject({ password: REDACTED });
    expect(Reflect.get(Object(output), "self")).toBe(output);
  });

  it("returns a redacted error of the same class with its stack", () => {
    class ConnectionError extends Error {
      public readonly connectionString = "postgres://u:p@h/db";

      public readonly attempt = 3;
    }
    const error = new ConnectionError("cannot reach postgres://u:p@h/db", {
      cause: new Error("token=abc"),
    });

    const output = redact(error);

    expect(output).toBeInstanceOf(ConnectionError);
    expect(output).not.toBe(error);
    expect(output).toMatchObject({
      message: `cannot reach postgres://u:${REDACTED}@h/db`,
      connectionString: REDACTED,
      attempt: 3,
    });
    expect(Reflect.get(Object(output), "stack")).toContain(
      `postgres://u:${REDACTED}@h/db`,
    );
    expect(Reflect.get(Object(output), "cause")).toMatchObject({
      message: `token=${REDACTED}`,
    });
    expect(error.connectionString).toBe("postgres://u:p@h/db");
  });

  it("redacts what an object serializes to", () => {
    const url = new URL("https://user:pass@example.com/path");

    expect(redact({ url, at: new Date(0) })).toEqual({
      url: `https://user:${REDACTED}@example.com/path`,
      at: "1970-01-01T00:00:00.000Z",
    });
  });
});

describe("redactFields", () => {
  it("redacts the top-level keys too", () => {
    expect(redactFields({ secret: "s", context: "Agent" })).toEqual({
      secret: REDACTED,
      context: "Agent",
    });
  });
});

describe("redactText on a value that is not text at runtime", () => {
  it("reads an Error as its name and message, still redacted", () => {
    expect(
      redactText(new Error("Cannot update: token=FAKEVALUE1 refused")),
    ).toBe(`Error: Cannot update: token=${REDACTED} refused`);
  });

  it.each([
    [42, "42"],
    [undefined, "undefined"],
    [null, "null"],
    [{ toString: () => "described" }, "described"],
  ])("reads %o as text", (value, text) => {
    expect(redactText(value)).toBe(text);
  });

  it("never throws on a value that cannot become text", () => {
    expect(redactText(Object.create(null))).toBe("[UNREADABLE]");
  });

  it("lets a logger handed an Error write it instead of throwing", () => {
    const written: string[] = [];
    const logger = createPinoLogger({
      level: "info",
      bindings: {},
      destination: { write: (line) => written.push(line) },
    });

    expect(() => {
      logger.warn(new Error("boom") as unknown as string);
    }).not.toThrow();
    expect(written.join("")).toContain('"msg":"Error: boom"');
  });
});

const HOSTILE_LENGTH = 64 * 1024;

describe("redactText on hostile input", () => {
  it("never returns more than its limit, and says what it cut", () => {
    const output = redactText("word ".repeat(200_000));

    expect(output.length).toBeLessThan(HOSTILE_LENGTH + 32);
    expect(output).toMatch(/\[TRUNCATED \d+\]$/);
  });

  it.each([0, 1, 5, 15, 40])(
    "keeps no fragment of a token cut %d characters in",
    (kept) => {
      const token = `ghp_${"F".repeat(36)}`;
      const prefix = "word "
        .repeat(HOSTILE_LENGTH / 5)
        .slice(0, HOSTILE_LENGTH - kept);

      const output = redactText(`${prefix}${token} tail`);

      expect(output).not.toContain("ghp_");
      expect(output).not.toContain("FFF");
    },
  );
});

describe("redactText secret families", () => {
  const github = `ghp_${"F".repeat(36)}`;
  const anthropic = `sk-ant-api03-${"F".repeat(24)}`;
  const aws = `AKIA${"F".repeat(16)}`;
  const jwt = `eyJ${"F".repeat(12)}.eyJ${"F".repeat(12)}.${"F".repeat(12)}`;

  it.each([
    ["env token", "CLAUDE_CODE_OAUTH_TOKEN=FAKEVALUE1", "FAKEVALUE1"],
    ["token in a URL user", `https://${github}@github.com/a/b`, github],
    [
      "x-access-token URL",
      `https://x-access-token:${github}@github.com/a/b`,
      github,
    ],
    ["bare GitHub token", `pushed with ${github} ok`, github],
    ["bare Anthropic key", `key ${anthropic} ok`, anthropic],
    ["bare AWS key id", `id ${aws} ok`, aws],
    ["bare JWT", `session ${jwt} ok`, jwt],
    ["colon token", "token: FAKEVALUE2", "FAKEVALUE2"],
    ["JSON text key", '{"apiKey":"FAKEVALUE3"}', "FAKEVALUE3"],
    ["password in a path", "GET /login/password=FAKEVALUE16", "FAKEVALUE16"],
    ["escaped JSON text", String.raw`{\"token\":\"FAKEVALUE4\"}`, "FAKEVALUE4"],
    ["AWS secret env", "AWS_SECRET_ACCESS_KEY=FAKEVALUE5", "FAKEVALUE5"],
    ["bearer header", "Authorization: Bearer FAKEVALUE6", "FAKEVALUE6"],
    ["other auth scheme", "Authorization: token FAKEVALUE7", "FAKEVALUE7"],
    ["first cookie", "Cookie: a=FAKEVALUE8; c=d", "FAKEVALUE8"],
    ["second cookie", "Cookie: a=b; c=FAKEVALUE9", "FAKEVALUE9"],
    ["flag and value", "run --token FAKEVALUE10 --verbose", "FAKEVALUE10"],
    ["api key flag", "run --api-key FAKEVALUE11", "FAKEVALUE11"],
    ["password flag", "run --password FAKEVALUE12", "FAKEVALUE12"],
    ["curl user", "curl -u admin:FAKEVALUE13 https://a.test", "FAKEVALUE13"],
    [
      "private key",
      "-----BEGIN PRIVATE KEY-----\nFAKEVALUE14\n-----END PRIVATE KEY-----",
      "FAKEVALUE14",
    ],
    [
      "PGP private key",
      "-----BEGIN PGP PRIVATE KEY BLOCK-----\nFAKEVALUE17\n-----END PGP PRIVATE KEY BLOCK-----",
      "FAKEVALUE17",
    ],
    [
      "encrypted private key",
      "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES\n\nFAKEVALUE15\n-----END RSA PRIVATE KEY-----",
      "FAKEVALUE15",
    ],
  ])("hides %s", (_family, text, secret) => {
    expect(redactText(text)).not.toContain(secret);
  });

  it.each([
    "host ready",
    "database migrated in 12 ms",
    "SyntaxError: Unexpected token: }",
    "SyntaxError: Unexpected token '<' in JSON at position 0",
    "auth: enabled",
    "token: expired",
    "failed auth: connection refused",
    "tokens=12 inputTokens: 40",
    "CACHE_KEY=home-page",
    "GET https://example.com/a@b user@example.com",
    "http://127.0.0.1:4173/app?page=2#top",
    "http://auth:3000/login",
    "persist-credentials: false",
    "hasPassword=true secret: null",
    'url.password === ""',
    'token == ""',
    "file:///Users/ada/work/app/dist/host/host.mjs:12:34",
    "ssh://git@github.com/acme/app.git",
    "at reset (/app/src/password-reset.service.ts:42:11)",
    "at load (/app/src/secrets.json:12:3)",
    "at login (/app/src/token.ts:7:1)",
    "at authorize (/app/node_modules/@scope/pkg@1.2.3/dist/auth.js:5:9)",
    "npm_config_local_prefix is unset",
    "task-1234567890abcdefghij done",
    'see {"url":"http://host.local","email":"ada@acme.test"}',
    "commit fbbf60c3eb9ae9173f69b2e3abea79da52221e1a",
    "uuid ca4bafb3-9c43-42f9-bdbe-d7458692ef79",
  ])("leaves %s alone", (text) => {
    expect(redactText(text)).toBe(text);
  });

  it.each([
    "postgres://app:FAKEVALUE@db/verdikt password=FAKEVALUE token: FAKEVALUE1",
    '{"apiKey":"FAKEVALUE","msg":"x"}',
    `https://${github}@github.com`,
    "Cookie: a=b; c=d",
    "run --token FAKEVALUE",
  ])("masks %s only once", (text) => {
    const once = redactText(text);

    expect(redactText(once)).toBe(once);
  });
});

describe("redactText on a secret known by its shape", () => {
  const body = "F4k3".repeat(10);
  const linkToken = "k7Qm-2x_".repeat(6).slice(0, 43);
  const jwt = `eyJ${body}.eyJ${body}.${body}`;

  it.each([
    ["a GitHub token after an underscore", `my_ghp_${body} ok`, "my_"],
    ["a GitHub token after a JSON escape", `a\\nghp_${body} ok`, "a\\n"],
    ["a GitHub token after a URL escape", `a%20ghp_${body} ok`, "a%20"],
    [
      "a GitHub token after a terminal colour",
      `\u001b[31mghp_${body} ok`,
      "\u001b[31m",
    ],
    ["an Anthropic key after an underscore", `my_sk-ant-${body} ok`, "my_"],
    ["an npm token after an underscore", `my_npm_${body} ok`, "my_"],
    ["a JWT after an underscore", `session_${jwt} ok`, "session_"],
    ["a JWT after a dash", `session-${jwt} ok`, "session-"],
    ["a JWT after a JSON escape", `a\\n${jwt} ok`, "a\\n"],
    ["a webhook signing secret", `with whsec_${body} ok`, "with "],
    ["a Linear key", `with lin_api_${body} ok`, "with "],
    ["a Linear OAuth token", `with lin_oauth_${body} ok`, "with "],
    ["a Google access token", `with ya29.a0-${body} ok`, "with "],
    [
      "a key in a query",
      `https://a.test/v1?key=${body} ok`,
      "https://a.test/v1?key=",
    ],
    [
      "a key later in a query",
      `https://a.test/v1?a=b&key=${body} ok`,
      "https://a.test/v1?a=b&key=",
    ],
    [
      "the token of a reset link",
      `at https://verdikt.example.com/reset/${linkToken} ok`,
      "at https://verdikt.example.com/reset/",
    ],
    [
      "the token of an encoded reset link",
      `https%3A%2F%2Fverdikt.example.com%2Freset%2F${linkToken} ok`,
      "https%3A%2F%2Fverdikt.example.com%2Freset%2F",
    ],
    [
      "the token of a reset link in escaped JSON",
      String.raw`https:\/\/verdikt.example.com\/reset\/${linkToken} ok`,
      String.raw`https:\/\/verdikt.example.com\/reset` + "\\/",
    ],
  ])("hides %s and nothing around it", (_shape, text, before) => {
    const once = redactText(text);

    expect(once).toBe(`${before}${REDACTED} ok`);
    expect(redactText(once)).toBe(once);
  });

  it("hides an AWS key id between underscores", () => {
    expect(redactText(`a_AKIA${"F".repeat(16)}_b`)).toBe(`a_${REDACTED}_b`);
  });

  it("hides the token of a reset link in Markdown emphasis", () => {
    expect(redactText(`_/reset/${linkToken}_`)).toBe(`_/reset/${REDACTED}_`);
  });

  it("keeps an invitation link, which the first admin reads in the log of the server", () => {
    const text = `Open this link: https://verdikt.example.com/invite/${linkToken}`;

    expect(redactText(text)).toBe(text);
  });

  it.each([
    "the password is wrong",
    '{"msg":"the password is required","statusCode":400,"path":"/a"}',
    "the password is required(401)",
    "the password is required since 2026",
    "a password is 12 characters long",
    "the password is SHA-256 hashed",
    "https://a.test/list?key=home-page&page=2",
    "https://a.test/list?key=the-quarterly-review-of-the-cart",
    "the highs_and_lows_of_the_whole_year",
    "disk-usage-of-the-whole-machine",
    "my_task-1234567890abcdefghij",
    "https://a.test/reset/password-reset.service.ts",
    "GET /reset/[redacted]",
    `/reset/${"ab12".repeat(16)}`,
    `/preset/${linkToken}`,
    "commit_fbbf60c3eb9ae9173f69b2e3abea79da52221e1a",
    "uuid_ca4bafb3-9c43-42f9-bdbe-d7458692ef79",
    "ya29.ts whsec_test lin_api_key",
  ])("leaves %s alone", (text) => {
    expect(redactText(text)).toBe(text);
  });
});

describe("redactText keeps what surrounds a secret", () => {
  it.each([
    ['{"token":"FAKEVALUE1","a":1}', `{"token":"${REDACTED}","a":1}`],
    [
      String.raw`{\"token\":\"FAKEVALUE1\",\"a\":1}`,
      String.raw`{\"token\":\"${REDACTED}\",\"a\":1}`,
    ],
    ["run --token FAKEVALUE1 --verbose", `run --token ${REDACTED} --verbose`],
    [
      "curl -u admin:FAKEVALUE1 https://a.test",
      `curl -u admin:${REDACTED} https://a.test`,
    ],
    ["https://FAKEVALUE1@a.test/b", `https://${REDACTED}@a.test/b`],
    ["secret_token: hunter", `secret_token: ${REDACTED}`],
    ['password="FAKEVALUE1', `password="${REDACTED}"`],
    ['run --token "FAKE VALUE1" now', `run --token ${REDACTED} now`],
    ["run --token 'FAKE VALUE1' now", `run --token ${REDACTED} now`],
    ["https://a.test?next=b@c", "https://a.test?next=b@c"],
    ["password=trueFAKE1", `password=${REDACTED}`],
    ["password=FAKE1true", `password=${REDACTED}`],
    ["token: abc", "token: abc"],
    ["token: ab1c", `token: ${REDACTED}`],
    [`token: ${"a".repeat(15)}`, `token: ${"a".repeat(15)}`],
    [`token: ${"a".repeat(16)}`, `token: ${REDACTED}`],
  ])("cleans %s", (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });
});

describe("keptLength", () => {
  it.each([
    ["a text within the limit", { text: "one two", limit: 7, kept: 7 }],
    ["a word cut by the limit", { text: "one two", limit: 5, kept: 3 }],
    [
      "spaces before the word cut",
      { text: "one \t\r\n two", limit: 9, kept: 3 },
    ],
    ["one word longer than the limit", { text: "onetwo", limit: 3, kept: 0 }],
    ["a text that starts with a space", { text: " onetwo", limit: 3, kept: 0 }],
  ])("cuts %s between words", (_text, { text, limit, kept }) => {
    expect(keptLength(text, limit)).toBe(kept);
  });
});

describe("redact on an error", () => {
  it("copies its own name, and leaves its cause and stack out of its keys", () => {
    const error = new Error("boom", { cause: "token=FAKEVALUE1" });
    error.name = "SyncError";

    const output = redact(error);

    expect(output).toMatchObject({ name: "SyncError", message: "boom" });
    expect(Object.keys(Object(output))).toEqual(["name"]);
    expect(Reflect.get(Object(output), "cause")).toBe(`token=${REDACTED}`);
  });

  it("copies an error that is its own cause", () => {
    const error = new Error("boom");
    error.cause = error;

    const output = redact(error);

    expect(Reflect.get(Object(output), "cause")).toBe(output);
  });

  it("leaves an error without a stack without one", () => {
    const error = new Error("boom");
    Reflect.set(error, "stack", undefined);

    expect(Reflect.get(Object(redact(error)), "stack")).toBeUndefined();
  });

  it("copies a list that holds itself", () => {
    const list: unknown[] = ["token=FAKEVALUE1"];
    list.push(list);

    const output = redact(list);

    expect(Reflect.get(Object(output), 0)).toBe(`token=${REDACTED}`);
    expect(Reflect.get(Object(output), 1)).toBe(output);
  });
});

describe("redact on what a logger may be given", () => {
  it("never passes the bytes of a buffer or a typed array", () => {
    expect(
      redact({
        body: Buffer.from("password=FAKEVALUE"),
        view: new Uint8Array([1, 2, 3]),
        raw: new ArrayBuffer(4),
      }),
    ).toEqual({
      body: "[BINARY 18 bytes]",
      view: "[BINARY 3 bytes]",
      raw: "[BINARY 4 bytes]",
    });
  });

  it("masks a secret held by a key", () => {
    expect(
      JSON.stringify(redact({ "https://u:FAKEVALUE@h": 1 })),
    ).not.toContain("FAKEVALUE");
  });

  it.each([
    "passphrase",
    "signature",
    "bearer",
    "jwt",
    "GH_PAT",
    "NPM_AUTH",
    "oauth",
  ])("treats %s as a secret", (key) => {
    expect(isSecretKey(key)).toBe(true);
  });

  it("keeps the other fields when a getter throws", () => {
    const fields = {
      kept: "ok",
      get broken(): string {
        throw new Error("FAKEVALUE from a getter");
      },
    };

    expect(redact(fields)).toEqual({ kept: "ok", broken: "[UNREADABLE]" });
    expect(redactFields(fields)).toEqual({
      kept: "ok",
      broken: "[UNREADABLE]",
    });
  });

  it("does not throw on fields that refuse to be read", () => {
    const fields = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("FAKEVALUE from a proxy");
        },
      },
    );

    expect(redactFields(fields)).toEqual({ redactionFailed: true });
  });

  it("does not throw when toJSON throws", () => {
    class Hostile {
      public toJSON(): never {
        throw new Error("FAKEVALUE from toJSON");
      }
    }

    expect(redact({ hostile: new Hostile() })).toEqual({
      hostile: "[UNREADABLE]",
    });
  });

  it("does not throw on a proxy that refuses to be read", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("FAKEVALUE from a proxy");
        },
      },
    );

    expect(redact({ hostile })).toEqual({ hostile: "[UNREADABLE]" });
  });

  it("stops at a depth instead of overflowing the stack", () => {
    let deep: Record<string, unknown> = { password: "FAKEVALUE" };
    for (let level = 0; level < 200_000; level += 1) {
      deep = { next: deep };
    }

    const text = JSON.stringify(redactFields({ deep }));

    expect(text).toContain("[DEPTH]");
    expect(text).not.toContain("FAKEVALUE");
  });

  it("stops at a toJSON that returns itself", () => {
    class Endless {
      public toJSON(): this {
        return this;
      }
    }

    expect(() => redact({ endless: new Endless() })).not.toThrow();
  });

  it("stops at a toJSON that multiplies itself", () => {
    class Multiplying {
      public toJSON(): unknown {
        return {
          a: new Multiplying(),
          b: new Multiplying(),
          c: new Multiplying(),
          d: new Multiplying(),
        };
      }
    }

    expect(() => redact({ bomb: new Multiplying() })).not.toThrow();
  });

  it("does not throw through the pino formatter", () => {
    const written: string[] = [];
    const logger = createPinoLogger({
      level: "info",
      bindings: {},
      destination: { write: (line) => written.push(line) },
    });

    logger.info("kept", {
      get broken(): string {
        throw new Error("FAKEVALUE");
      },
    });

    expect(written.join("")).toContain('"msg":"kept"');
    expect(written.join("")).not.toContain("FAKEVALUE");
  });
});
