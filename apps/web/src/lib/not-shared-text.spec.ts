import { describe, expect, it } from "vitest";

import { notSharedText } from "~/lib/not-shared-text";

describe("notSharedText", () => {
  it.each([
    ["pdf", "Not shared: PDFs are not kept by Northwind"],
    ["image", "Not shared: images are not kept by Northwind"],
    ["other-file", "Not shared: other files are not kept by Northwind"],
    ["markdown", "Not shared: Markdown files are not kept by Northwind"],
    ["html", "Not shared: HTML files are not kept by Northwind"],
  ] as const)(
    "names the %s kind the organisation does not keep",
    (kind, text) => {
      expect(
        notSharedText(
          { name: "a", kind, notShared: "kind", maxBytes: 1 },
          "Northwind",
        ),
      ).toBe(text);
    },
  );

  it.each([
    [25 * 1024 * 1024, "Not shared: larger than 25 MB"],
    [1536 * 1024, "Not shared: larger than 1.5 MB"],
    [1024, "Not shared: larger than 1 kB"],
    [900, "Not shared: larger than 900 bytes"],
  ])("gives the size limit %i in a readable unit", (maxBytes, text) => {
    expect(
      notSharedText(
        { name: "a", kind: "pdf", notShared: "size", maxBytes },
        "Northwind",
      ),
    ).toBe(text);
  });
});
