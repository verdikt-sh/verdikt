import { outputLines } from "@repo/core/libs/process/output-lines";
import { describe, expect, it } from "vitest";

describe("outputLines", () => {
  it("gives whole lines of one stream, wherever the pieces are cut", () => {
    const lines: string[] = [];
    const take = outputLines("out", (line) => lines.push(line));
    const bytes = new TextEncoder().encode("one é\ntwo\nthree");

    take({ stream: "out", bytes: bytes.slice(0, 5) });
    take({ stream: "err", bytes: new TextEncoder().encode("said aside\n") });
    take({ stream: "out", bytes: bytes.slice(5) });

    expect(lines).toStrictEqual(["one é", "two"]);
  });
});
