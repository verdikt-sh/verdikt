import {
  SCRIPT_LOG_LIMITS,
  type ScriptLogBuffer,
  ScriptLogDomainService,
} from "@repo/core/modules/script/domain/services/script-log/script-log.domain-service";
import { secretMaskOf } from "@repo/core/test-utils/flow-secret-testing";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

const encoder = new TextEncoder();

function texts(buffer: ScriptLogBuffer): string[] {
  return buffer.lines.map((line) => line.text);
}

describe("ScriptLogDomainService", () => {
  const logs = new ScriptLogDomainService();

  function written(pieces: readonly Uint8Array[]): ScriptLogBuffer {
    const buffer = logs.buffer({ lines: 5, chars: 20, lineChars: 1000 });
    for (const bytes of pieces) {
      logs.take(buffer, { stream: "out", bytes });
    }
    logs.flush(buffer);
    return buffer;
  }

  it("joins a line cut between two pieces, and keeps each stream apart", () => {
    const buffer = logs.buffer();

    logs.take(buffer, { stream: "out", bytes: encoder.encode("hel") });
    logs.take(buffer, { stream: "err", bytes: encoder.encode("warn\n") });
    logs.take(buffer, { stream: "out", bytes: encoder.encode("lo\nnext") });
    logs.flush(buffer);

    expect(buffer.lines).toEqual([
      { n: 0, stream: "err", text: "warn" },
      { n: 1, stream: "out", text: "hello" },
      { n: 2, stream: "out", text: "next" },
    ]);
  });

  it("decodes a character cut between two pieces", () => {
    const buffer = logs.buffer();
    const bytes = encoder.encode("café ✔\n");

    logs.take(buffer, { stream: "out", bytes: bytes.slice(0, 4) });
    logs.take(buffer, { stream: "out", bytes: bytes.slice(4, 8) });
    logs.take(buffer, { stream: "out", bytes: bytes.slice(8) });

    expect(texts(buffer)).toEqual(["café ✔"]);
  });

  it("drops escape sequences and control characters, and keeps tabs", () => {
    expect(
      logs.clean(
        "\u001b[1;32m✔\u001b[0m done\u001b]0;title\u0007\tok\u0008\u001b]8;;x\u001b\\\u001b(B!",
      ),
    ).toBe("✔ done\tok!");
  });

  it("keeps what a carriage return wrote last on a line, and drops a CRLF's return", () => {
    expect(logs.clean("Progress 10%\rProgress 100%")).toBe("Progress 100%");
    expect(logs.clean("windows\r")).toBe("windows");
  });

  it("drops the oldest lines past the line count it keeps, and counts them", () => {
    const buffer = logs.buffer({ lines: 3, chars: 1000, lineChars: 100 });

    logs.take(buffer, {
      stream: "out",
      bytes: encoder.encode("1\n2\n3\n4\n5\n"),
    });

    expect(texts(buffer)).toEqual(["3", "4", "5"]);
    expect([buffer.dropped, buffer.next]).toEqual([2, 5]);
    expect(logs.after(buffer, 0).map((line) => line.n)).toEqual([2, 3, 4]);
    expect(logs.after(buffer, 4).map((line) => line.n)).toEqual([4]);
    expect(logs.log(buffer)).toEqual({ lines: buffer.lines, dropped: 2 });
  });

  it("drops the oldest lines past the characters it keeps, never the last one", () => {
    const buffer = logs.buffer({ lines: 100, chars: 6, lineChars: 100 });

    logs.take(buffer, {
      stream: "out",
      bytes: encoder.encode("aaa\nbbb\nccc\ndddddddddd\n"),
    });

    expect(texts(buffer)).toEqual(["dddddddddd"]);
    expect(buffer.dropped).toBe(3);
  });

  it("cuts a line longer than it keeps into its own line", () => {
    const buffer = logs.buffer({ lines: 100, chars: 1000, lineChars: 4 });

    logs.take(buffer, { stream: "out", bytes: encoder.encode("abcdef") });
    logs.take(buffer, { stream: "out", bytes: encoder.encode("gh\n") });

    expect(texts(buffer)).toEqual(["abcdef", "gh"]);
  });

  it("hands each whole line to the buffer's mask before it keeps it", () => {
    const buffer = logs.buffer(undefined, {
      text: (text) => text.replace("hunter2", "••••"),
      cutAt: (text) => text.length,
    });

    logs.take(buffer, { stream: "out", bytes: encoder.encode("pass hun") });
    logs.take(buffer, { stream: "out", bytes: encoder.encode("ter2\n") });

    expect(texts(buffer)).toEqual(["pass ••••"]);
  });

  it("cuts a line too long to wait for its end only where no secret sits across the cut", () => {
    const planted = "planted-secret-value-9931";
    const masks = secretMaskOf([{ name: "PLANTED_TOKEN", value: planted }]);
    const buffer = logs.buffer(
      { ...SCRIPT_LOG_LIMITS, lineChars: 32 },
      { text: masks.maskText, cutAt: masks.logCutAt },
    );

    logs.take(buffer, {
      stream: "out",
      bytes: encoder.encode(`${"x".repeat(40)}${planted.slice(0, 10)}`),
    });
    logs.take(buffer, {
      stream: "out",
      bytes: encoder.encode(`${planted.slice(10)}\n`),
    });

    const shown = texts(buffer).join("|");

    expect(shown).toContain("•••• PLANTED_TOKEN");
    for (let at = 0; at + 6 <= planted.length; at += 1) {
      expect(shown).not.toContain(planted.slice(at, at + 6));
    }
  });

  it("waits, without an empty line, while a secret longer than a line may still end in what it holds", () => {
    const planted = `planted-${"z".repeat(40)}`;
    const masks = secretMaskOf([{ name: "PLANTED_TOKEN", value: planted }]);
    const buffer = logs.buffer(
      { ...SCRIPT_LOG_LIMITS, lineChars: 16 },
      { text: masks.maskText, cutAt: masks.logCutAt },
    );

    for (const piece of ["start ", planted.slice(0, 12), planted.slice(12)]) {
      logs.take(buffer, { stream: "out", bytes: encoder.encode(piece) });
    }
    logs.take(buffer, { stream: "out", bytes: encoder.encode(" end\n") });

    expect(texts(buffer)).not.toContain("");
    expect(texts(buffer).join("")).not.toContain(planted.slice(0, 12));
    expect(texts(buffer).join("")).toContain("•••• PLANTED_TOKEN");
  });

  it("keeps the same log wherever its bytes were cut", async () => {
    const text = fc
      .array(
        fc.constantFrom("a", "é", "✔", "😀", "\r", "\n", "\t", "\u001b[1m"),
        { maxLength: 60 },
      )
      .map((parts) => parts.join(""));

    await fc.assert(
      fc.property(
        text,
        fc.array(fc.nat(200), { maxLength: 6 }),
        (whole, cuts) => {
          const bytes = encoder.encode(whole);
          const ends = [...cuts, bytes.length]
            .map((cut) => Math.min(cut, bytes.length))
            .toSorted((a, b) => a - b);
          const pieces = ends.map((to, index) =>
            bytes.slice(ends[index - 1] ?? 0, to),
          );

          expect(logs.log(written(pieces))).toEqual(logs.log(written([bytes])));
        },
      ),
      { seed: 1 },
    );
  });

  it("keeps as many of the last lines as its two limits allow, however they were written", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.array(fc.nat(12), { maxLength: 4 }), { maxLength: 12 }),
        fc.nat(12),
        (pieces, unfinished) => {
          const buffer = written([
            ...pieces.map((lengths) =>
              encoder.encode(
                lengths.map((length) => `${"x".repeat(length)}\n`).join(""),
              ),
            ),
            encoder.encode("x".repeat(unfinished)),
          ]);
          const all = [
            ...pieces.flat(),
            ...(unfinished > 0 ? [unfinished] : []),
          ];
          const kept = all.filter((_length, index) => {
            const from = all.slice(index);
            const chars = from.reduce((total, length) => total + length, 0);
            return from.length === 1 || (from.length <= 5 && chars <= 20);
          });

          expect(buffer.lines.map((line) => line.text.length)).toEqual(kept);
          expect(buffer.dropped).toBe(all.length - kept.length);
        },
      ),
      { seed: 1, numRuns: 300 },
    );
  });
});
