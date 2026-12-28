import { describe, expect, it } from "vitest";

import { authorLine } from "./author-line.js";

describe("authorLine", () => {
  it("names the AI after the author, only when there is one", () => {
    const author = { name: "Marie" };
    expect(authorLine({ author, writtenWith: "Codex" })).toBe(
      "Marie via Codex",
    );
    expect(authorLine({ author, writtenWith: null })).toBe("Marie");
  });
});
