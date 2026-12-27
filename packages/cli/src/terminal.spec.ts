import { PassThrough, Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { answerTyped } from "./terminal.js";

describe("an answer typed in a terminal", () => {
  it("hides what is typed before it asks for it, and never writes it back", async () => {
    const events: string[] = [];
    const input = Object.assign(new PassThrough(), {
      setRawMode: (raw: boolean) => {
        events.push(raw ? "raw" : "cooked");
      },
    });
    const output = new Writable({
      write: (chunk: Buffer, _encoding, done) => {
        events.push(chunk.toString("utf8"));
        done();
      },
    });
    const typed = answerTyped(
      { input, output, onInterrupt: () => undefined },
      { text: "Value of NPM_TOKEN: ", shown: false },
    );
    input.write("supersecret\r");
    await expect(typed).resolves.toBe("supersecret");
    expect(events).toEqual(["raw", "Value of NPM_TOKEN: ", "cooked", "\n"]);
  });
});
