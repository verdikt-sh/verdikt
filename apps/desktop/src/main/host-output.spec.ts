import { describe, expect, it } from "vitest";

import {
  HOST_LINE_MAX_LENGTH,
  hidePrivateKeys,
  hostLogLine,
  splitLines,
} from "./host-output.js";

const time = new Date("2026-11-03T10:00:00.000Z");

describe("splitLines", () => {
  it("emits whole lines across chunks and skips blank ones", () => {
    const lines: string[] = [];
    const splitter = splitLines((line) => lines.push(line));

    splitter.push(Buffer.from('{"msg":"o'));
    splitter.push(Buffer.from('ne"}\r\n\nsecond\nthi'));
    splitter.end();

    expect(lines).toEqual(['{"msg":"one"}', "second", "thi"]);
  });

  it("keeps a character split between two chunks whole", () => {
    const lines: string[] = [];
    const splitter = splitLines((line) => lines.push(line));
    const bytes = Buffer.from("é\n");

    splitter.push(bytes.subarray(0, 1));
    splitter.push(bytes.subarray(1));

    expect(lines).toEqual(["é"]);
  });

  it("cuts a line that never ends at its maximum length and drops the rest", () => {
    const lines: string[] = [];
    const splitter = splitLines((line) => lines.push(line));
    const head = "word ".repeat(HOST_LINE_MAX_LENGTH / 5);

    splitter.push(Buffer.from(`${head}xxxxx`));

    expect(lines).toEqual([head.trimEnd()]);
    splitter.end();
    expect(lines.at(-1)).toBe("[TRUNCATED 6]");
  });
});

describe("hostLogLine", () => {
  it("keeps a JSON line as the host wrote it", () => {
    const line = '{"level":"info","service":"host","msg":"ready"}';

    expect(hostLogLine(line, { stream: "stdout", run: "r1", time })).toBe(line);
  });

  it("wraps any other line, at warn level on stderr, with its secrets masked", () => {
    const wrapped = hostLogLine("crash password=hunter2", {
      stream: "stderr",
      run: "r1",
      time,
    });

    expect(JSON.parse(wrapped)).toEqual({
      level: "warn",
      time: "2026-11-03T10:00:00.000Z",
      service: "host",
      run: "r1",
      msg: "crash password=[REDACTED]",
    });
  });

  it("names the service whose output it wraps", () => {
    const wrapped = hostLogLine("Segmentation fault", {
      stream: "stderr",
      run: "r1",
      time,
      service: "pty",
    });

    expect(JSON.parse(wrapped)).toMatchObject({ service: "pty" });
  });

  it("wraps a stdout line at info level and a JSON array like any other line", () => {
    const wrapped = hostLogLine("[1,2]", { stream: "stdout", run: "r1", time });

    expect(JSON.parse(wrapped)).toEqual({
      level: "info",
      time: "2026-11-03T10:00:00.000Z",
      service: "host",
      run: "r1",
      msg: "[1,2]",
    });
  });
});

function pipeline(chunks: readonly Buffer[]): string[] {
  const written: string[] = [];
  const splitter = splitLines(
    hidePrivateKeys((line) => {
      written.push(hostLogLine(line, { stream: "stdout", run: "r1", time }));
    }),
  );
  for (const chunk of chunks) {
    splitter.push(chunk);
  }
  splitter.end();
  return written;
}

function chunksOf(text: string, size = 64 * 1024): Buffer[] {
  const bytes = Buffer.from(text);
  const chunks: Buffer[] = [];
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(bytes.subarray(start, start + size));
  }
  return chunks;
}

describe("the host output pipeline on a hostile line", () => {
  it("handles a JSON line nested as deep as it can be", () => {
    const line = `${'{"a":'.repeat(13_000)}1${"}".repeat(13_000)}`;

    expect(() => pipeline(chunksOf(`${line}\n`))).not.toThrow();
  });
});

describe("a secret across the line limit", () => {
  const secret = `FAKE-HEAD-${"F".repeat(20)}-FAKE-TAIL`;

  it.each([1, 5, 10, 20, 30, 39])(
    "leaves nothing of a password cut %d characters in",
    (kept) => {
      const prefix = "word "
        .repeat(HOST_LINE_MAX_LENGTH / 5)
        .slice(0, HOST_LINE_MAX_LENGTH - kept - "password=".length);
      const text = `${prefix}password=${secret}${" more words".repeat(400)}\n`;

      for (const size of [1024, 64 * 1024, text.length]) {
        const written = pipeline(chunksOf(text, size)).join("\n");

        expect(written).not.toContain("FAKE-TAIL");
        expect(written).not.toContain("FFF");
        expect(written).not.toContain("FAKE-HEAD");
      }
    },
  );

  it("does not write the end of a cut line as a line of its own", () => {
    const lines: string[] = [];
    const splitter = splitLines((line) => lines.push(line));

    splitter.push(
      Buffer.from(`${"word ".repeat(HOST_LINE_MAX_LENGTH / 5 + 40)}\nnext\n`),
    );
    splitter.end();

    expect(lines).toHaveLength(3);
    expect(lines[0]?.length).toBeLessThanOrEqual(HOST_LINE_MAX_LENGTH);
    expect(lines[1]).toMatch(/^\[TRUNCATED \d+\]$/);
    expect(lines[2]).toBe("next");
  });

  it("goes back to normal after a cut line ends", () => {
    const lines: string[] = [];
    const splitter = splitLines((line) => lines.push(line));

    splitter.push(Buffer.from("y".repeat(HOST_LINE_MAX_LENGTH + 5)));
    splitter.push(Buffer.from("y".repeat(HOST_LINE_MAX_LENGTH)));
    splitter.push(Buffer.from("y\nafter\n"));
    splitter.end();

    expect(lines).toEqual([
      `[TRUNCATED ${String(HOST_LINE_MAX_LENGTH * 2 + 6)}]`,
      "after",
    ]);
  });
});

describe("a JSON object line", () => {
  const secret = "FAKEVALUE";

  it("is masked by key, by value and by key name, and stays JSON", () => {
    const written = hostLogLine(
      JSON.stringify({
        level: "info",
        msg: `failed password=${secret}`,
        password: secret,
        nested: { url: `postgres://u:${secret}@h/db`, count: 3 },
        [`https://u:${secret}@h`]: 1,
      }),
      { stream: "stdout", run: "r1", time },
    );

    expect(written).not.toContain(secret);
    expect(JSON.parse(written)).toMatchObject({
      level: "info",
      password: "[REDACTED]",
      nested: { count: 3 },
    });
  });

  it("stays JSON when a masked value is next to an escaped quote", () => {
    const written = hostLogLine(
      JSON.stringify({ msg: `a token=${secret}"b c` }),
      { stream: "stdout", run: "r1", time },
    );

    expect(written).not.toContain(secret);
    expect(() => {
      JSON.parse(written);
    }).not.toThrow();
  });

  it("does not let a __proto__ key reach any prototype", () => {
    const written = hostLogLine(
      `{"__proto__":{"polluted":"${secret}"},"msg":"x"}`,
      { stream: "stdout", run: "r1", time },
    );

    expect(Reflect.get({}, "polluted")).toBeUndefined();
    expect(JSON.parse(written)).toMatchObject({ msg: "x" });
  });

  it("is bounded like any other line when it arrives complete", () => {
    const line = JSON.stringify({
      msg: "word ".repeat(200_000),
      password: secret,
    });

    const written = pipeline(chunksOf(`${line}\n`));

    expect(written.join("")).not.toContain(secret);
    expect(written).toEqual([
      expect.stringContaining("word word"),
      expect.stringContaining("[TRUNCATED 934501]"),
    ]);
    for (const each of written) {
      expect(each.length).toBeLessThan(HOST_LINE_MAX_LENGTH + 1024);
    }
  });

  it("bounds a line that arrives in two chunks", () => {
    const written = pipeline([
      Buffer.from("word ".repeat(12 * 1024)),
      Buffer.from(`${"word ".repeat(12 * 1024)}\n`),
    ]);

    expect(written).toEqual([
      expect.stringContaining("word word"),
      expect.stringContaining("[TRUNCATED 57346]"),
    ]);
    for (const each of written) {
      expect(each.length).toBeLessThan(HOST_LINE_MAX_LENGTH + 1024);
    }
  });
});

describe("a private key written over several lines", () => {
  const body = "FAKEPEMBODY";

  it("loses its body and keeps the lines around it", () => {
    const written = pipeline([
      Buffer.from(
        `before\n-----BEGIN RSA PRIVATE KEY-----\n${body}\n${body}\n-----END RSA PRIVATE KEY-----\nafter\n`,
      ),
    ]).join("\n");

    expect(written).not.toContain(body);
    expect(written).toContain('"msg":"before"');
    expect(written).toContain('"msg":"after"');
  });

  it("stops hiding when the end of the key never comes", () => {
    const lines = Array.from({ length: 300 }, (_, index) => `line ${index}`);

    const written = pipeline([
      Buffer.from(`-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n`),
    ]).join("\n");

    expect(written).toContain('"msg":"line 299"');
  });

  it("does not open on a key that closes on its own line", () => {
    const written = pipeline([
      Buffer.from(
        `-----BEGIN PRIVATE KEY----- ${body} -----END PRIVATE KEY-----\nafter\n`,
      ),
    ]).join("\n");

    expect(written).not.toContain(body);
    expect(written).toContain('"msg":"after"');
  });
});
