import { shebangOf } from "@repo/core/libs/text/shebang";
import { describe, expect, it } from "vitest";

describe("shebangOf", () => {
  it.each([
    ["#!/bin/bash\necho", ["/bin/bash"]],
    ["#! /usr/bin/env -S  deno run\r\n", ["/usr/bin/env", "-S", "deno", "run"]],
    ["#!\necho", []],
    ["echo #!/bin/bash", []],
    ["", []],
  ])("reads the words after the mark of %j", (content, words) => {
    expect(shebangOf(content)).toEqual(words);
  });
});
