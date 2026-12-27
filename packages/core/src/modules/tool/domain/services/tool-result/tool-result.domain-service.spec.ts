import { ToolResultDomainService } from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import type { ToolOutput } from "@repo/core/modules/tool/domain/tool/tool.types";
import { secretMaskOf } from "@repo/core/test-utils/flow-secret-testing";
import { describe, expect, it } from "vitest";

const service = new ToolResultDomainService();
const KEY = 'tok"en-planted\n4417';
const { maskText } = secretMaskOf([{ name: "API_KEY", value: KEY }]);

function declared(name: string, required = true): ToolOutput {
  return { name, type: "text", required };
}

function read(
  printed: string | { text: string; isCut: boolean },
  outputs: ToolOutput[] = [],
) {
  return service.read({
    printed:
      typeof printed === "string" ? { text: printed, isCut: false } : printed,
    declared: outputs,
    mask: maskText,
  });
}

function given(text: string, outputs: ToolOutput[] = []) {
  return Object.fromEntries(
    (read(text, outputs).outputs ?? []).map(({ name, value }) => [name, value]),
  );
}

describe("ToolResultDomainService", () => {
  it("gives each field of a JSON object as an output", () => {
    expect(
      given(
        '{"count": 3, "id": "a b", "ok": true, "none": null, "tags": ["x", 1]}\n',
      ),
    ).toEqual({
      count: "3",
      id: "a b",
      ok: "true",
      none: null,
      tags: '["x",1]',
    });
  });

  it("tells a text from what only reads like a number or a list", () => {
    const { outputs } = read('{"a": "1.10", "b": 1.1, "c": "[1]", "d": [1]}');
    expect(outputs?.map(({ isText }) => isText)).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("keeps every digit of a long id", () => {
    expect(given('{"id": 12345678901234567890}')).toEqual({
      id: "12345678901234567890",
    });
  });

  it.each(["3 clients\nfound", "[1, 2]", '"text"', "{not json", "12"])(
    "gives %j as the text it is, under result",
    (text) => {
      expect(given(`${text}\n`)).toEqual({ result: text });
    },
  );

  it("gives nothing when the script printed nothing", () => {
    expect(read("\n")).toEqual({ outputs: [], problem: null });
  });

  it("fails and names each declared output that is missing", () => {
    expect(
      read('{"id": 1}', [
        declared("id"),
        declared("count"),
        declared("email"),
        declared("note", false),
      ]),
    ).toEqual({
      outputs: null,
      problem:
        "It did not give count, email. A tool prints its outputs as one JSON object on stdout.",
    });
  });

  it("takes a declared output that is null, or a text for a declared result", () => {
    expect(given('{"id": null}', [declared("id")])).toEqual({ id: null });
    expect(given("done", [declared("result")])).toEqual({ result: "done" });
  });

  it("masks a secret in a value, a nested value and a name", () => {
    expect(
      given(JSON.stringify({ a: KEY, b: { deep: [KEY] }, [KEY]: 1 })),
    ).toEqual({
      a: "•••• API_KEY",
      b: '{"deep":["•••• API_KEY"]}',
      "•••• API_KEY": "1",
    });
  });

  it("cuts a value at 64 KiB, between two characters, and says so", () => {
    const [output] = read(`x${"é".repeat(40_000)}`).outputs ?? [];

    expect(output?.isCut).toBe(true);
    expect(output?.value).toBe(`x${"é".repeat(32_767)}`);
  });

  it("refuses more than 100 outputs and a name over 64 characters", () => {
    const many = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`o${String(index)}`, 1]),
    );
    const long = "n".repeat(65);

    expect(read(JSON.stringify(many)).problem).toBe(
      "It gave 101 outputs: a tool gives 100 at most.",
    );
    expect(read(JSON.stringify({ [long]: 1 })).problem).toBe(
      `The name of an output holds 64 characters at most, not ${long}.`,
    );
  });

  it("fails on a JSON object too long to be read whole, and keeps the start of a long text", () => {
    expect(read({ text: '{"a": "xxx', isCut: true }).problem).toBe(
      "It printed more than 1 MiB on stdout, so its JSON cannot be read.",
    );
    expect(read({ text: "xxx", isCut: true }).outputs).toEqual([
      { name: "result", value: "xxx", isText: true, isCut: false },
    ]);
  });
});
