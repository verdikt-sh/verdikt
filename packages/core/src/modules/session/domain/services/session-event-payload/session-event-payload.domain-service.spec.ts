import { SessionEventPayloadDomainService } from "@repo/core/modules/session/domain/services/session-event-payload/session-event-payload.domain-service";
import { describe, expect, it } from "vitest";

const payload = new SessionEventPayloadDomainService();

function nested(depth: number): unknown {
  let value: unknown = "bottom";
  for (let level = 0; level < depth; level += 1) {
    value = { inner: value };
  }
  return value;
}

const NESTED = { kept: "s".repeat(40) };

function filled(last: number, item: unknown): Record<string, unknown> {
  return {
    ...Object.fromEntries(
      Array.from({ length: 7 }, (_, index) => [
        `key${String(index)}`,
        "s".repeat(500),
      ]),
    ),
    last: "s".repeat(last),
    item,
  };
}

describe("SessionEventPayloadDomainService.truncated", () => {
  it("keeps a small body as it is", () => {
    const body = {
      session_id: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b",
      tool_name: "Bash",
      tool_input: { command: "ls", timeout: 2, background: false },
      list: [1, null, "two"],
    };

    expect(payload.truncated(body)).toEqual(body);
  });

  it("cuts a string at 512 characters and says how many it cut", () => {
    const cut = payload.truncated({ prompt: "a".repeat(600) });

    expect(cut).toEqual({ prompt: `${"a".repeat(512)}… (88 more characters)` });
  });

  it("keeps a string of exactly 512 characters whole", () => {
    expect(payload.truncated("b".repeat(512))).toBe("b".repeat(512));
  });

  it("keeps the first 20 items of an array and says how many it dropped", () => {
    const items = Array.from({ length: 25 }, (_, index) => index);

    expect(payload.truncated({ items })).toEqual({
      items: [...items.slice(0, 20), "… (5 more items)"],
    });
  });

  it("counts the one item it dropped from an array of 21", () => {
    const items = Array.from({ length: 21 }, (_, index) => index);

    expect(payload.truncated(items)).toEqual([
      ...items.slice(0, 20),
      "… (1 more items)",
    ]);
  });

  it("keeps an array of exactly 20 items whole", () => {
    const items = Array.from({ length: 20 }, (_, index) => index);

    expect(payload.truncated(items)).toEqual(items);
  });

  it("replaces what lies deeper than 6 levels", () => {
    expect(payload.truncated(nested(6))).toEqual(nested(6));
    expect(payload.truncated(nested(7))).toEqual({
      inner: {
        inner: { inner: { inner: { inner: { inner: "… (deeper)" } } } },
      },
    });
  });

  it("keeps only the first-level keys and their scalars above 4 KiB", () => {
    const body = {
      hook_event_name: "PostToolUse",
      duration_ms: 12,
      interrupted: false,
      tool_response: Array.from({ length: 20 }, () => "x".repeat(500)),
      tool_input: { content: "y".repeat(500), more: "z".repeat(500) },
    };

    expect(payload.truncated(body)).toEqual({
      hook_event_name: "PostToolUse",
      duration_ms: 12,
      interrupted: false,
      tool_response: "… (array)",
      tool_input: "… (object)",
    });
  });

  it("stays under 4 KiB even when the first-level scalars alone are larger", () => {
    const body = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [
        `key${index}`,
        "s".repeat(500),
      ]),
    );

    const cut = payload.truncated(body);

    expect(Buffer.byteLength(JSON.stringify(cut))).toBeLessThanOrEqual(4096);
    expect(cut).toMatchObject({ key0: "s".repeat(500), "…": "13 more keys" });
  });

  it("keeps a body of exactly 4 KiB whole, and only its first level one byte above", () => {
    const room = 4096 - payload.bytesOf(filled(0, NESTED));

    expect(payload.bytesOf(filled(room, NESTED))).toBe(4096);
    expect(payload.truncated(filled(room, NESTED))).toEqual(
      filled(room, NESTED),
    );
    expect(payload.truncated(filled(room + 1, NESTED))).toEqual({
      ...filled(room + 1, NESTED),
      item: "… (object)",
    });
  });

  it("keeps the first level whole when it weighs exactly 4 KiB once flattened", () => {
    const room = 4096 - payload.bytesOf(filled(0, "… (array)"));
    const list = Array.from({ length: 20 }, () => "item");

    expect(payload.truncated(filled(room, list))).toEqual(
      filled(room, "… (array)"),
    );
    expect(payload.truncated(filled(room + 1, list))).toMatchObject({
      "…": "1 more keys",
    });
  });

  it("keeps as many first-level keys as 4 KiB holds, whatever their size", () => {
    for (let more = 0; more <= 200; more += 1) {
      const entries = Array.from(
        { length: 22 },
        (_, index): [string, string] => [
          `key${String(index).padStart(2, "0")}`,
          "s".repeat(index === 0 ? 300 + more : 300),
        ],
      );
      const holding = (kept: number): Record<string, string> => ({
        ...Object.fromEntries(entries.slice(0, kept)),
        "…": `${String(entries.length - kept)} more keys`,
      });
      const most = entries.findLastIndex(
        (_, index) => payload.bytesOf(holding(index)) <= 4096,
      );

      expect(payload.truncated(Object.fromEntries(entries))).toEqual(
        holding(most),
      );
    }
  });

  it("stays under 4 KiB for a large array at the top", () => {
    const body = Array.from({ length: 20 }, () => ["q".repeat(500)]);

    expect(payload.truncated(body)).toBe("… (array)");
  });

  it("turns what JSON cannot hold into null", () => {
    expect(
      payload.truncated({
        missing: undefined,
        infinite: Number.POSITIVE_INFINITY,
        big: 1n,
      }),
    ).toEqual({ missing: null, infinite: null, big: null });
    expect(payload.truncated(undefined)).toBeNull();
  });
});

describe("SessionEventPayloadDomainService.bytesOf", () => {
  it("measures a body as the bytes of its JSON", () => {
    expect(payload.bytesOf({ error: "é" })).toBe(14);
    expect(payload.bytesOf(null)).toBe(4);
  });

  it("measures nothing as no bytes", () => {
    expect(payload.bytesOf(undefined)).toBe(0);
  });
});
