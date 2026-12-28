import { describe, expect, it } from "vitest";

import { buildDocUrl } from "./doc-url.js";

const LINK = {
  server: "https://verdikt.northwind.dev",
  taskId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d",
  path: ".verdikt/tasks/speed-up/plan v2.md",
};

describe("buildDocUrl", () => {
  it("writes the https link of the document page, each segment encoded and its slashes kept", () => {
    expect(buildDocUrl(LINK)).toBe(
      "https://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/.verdikt/tasks/speed-up/plan%20v2.md",
    );
  });

  it("encodes accents, # and ? inside a segment", () => {
    expect(buildDocUrl({ ...LINK, path: "notes/résumé #2?.md" })).toBe(
      "https://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/notes/r%C3%A9sum%C3%A9%20%232%3F.md",
    );
  });

  it("writes no link longer than 2048 characters", () => {
    const fits = `${"a".repeat(2048 - 72)}.md`;

    expect(buildDocUrl({ ...LINK, path: fits })).toHaveLength(2048);
    expect(buildDocUrl({ ...LINK, path: `a${fits}` })).toBeNull();
  });
});
