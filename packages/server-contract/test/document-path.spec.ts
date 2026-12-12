import { describe, expect, it } from "vitest";

import {
  DEFAULT_DOCUMENT_SETTINGS,
  DOCUMENT_KINDS,
  DOCUMENT_PATH_MAX,
  type DocumentSettings,
  documentKindOf,
  documentKindsRead,
  documentPathRefusal,
  documentSettingsOf,
  drawnMediaTypeOf,
  isTaskDocument,
  LEGACY_DOCUMENT_SETTINGS,
  readsChange,
  readsDocument,
  sharingOf,
  sizeSharingOf,
} from "../src/document-path.js";

const MIB = 1024 * 1024;

describe("drawnMediaTypeOf", () => {
  it.each([
    ["shots/a.png", "image/png"],
    ["a.JPG", "image/jpeg"],
    ["a.jpeg", "image/jpeg"],
    ["a.gif", "image/gif"],
    ["a.webp", "image/webp"],
    ["a.svg", "image/svg+xml"],
    ["a.pdf", "application/pdf"],
    ["a.md", null],
    ["a.zip", null],
    [".hidden.png", null],
  ])("gives %j the media type %s", (path, mediaType) => {
    expect(drawnMediaTypeOf(path)).toBe(mediaType);
  });
});

describe("sharingOf", () => {
  const settings: DocumentSettings = {
    keptKinds: ["markdown", "pdf"],
    maxBytes: 1000,
  };

  it("shares a document of a kept kind", () => {
    expect(sharingOf("pdf", 10, settings)).toBe("shared");
  });

  it("holds back a document of a kind the settings do not keep", () => {
    expect(sharingOf("image", 10, settings)).toEqual({ notShared: "kind" });
  });

  it("shares a document of exactly the largest size, and holds back one byte more", () => {
    expect(sharingOf("markdown", 1000, settings)).toBe("shared");
    expect(sharingOf("markdown", 1001, settings)).toEqual({
      notShared: "size",
    });
  });

  it("names the kind before the size when both hold a document back", () => {
    expect(sharingOf("html", 5000, settings)).toEqual({ notShared: "kind" });
  });

  it("keeps Markdown, HTML, images and PDFs up to 25 MiB by default, never other files", () => {
    expect(sharingOf("image", 25 * MIB, DEFAULT_DOCUMENT_SETTINGS)).toBe(
      "shared",
    );
    expect(sharingOf("pdf", 25 * MIB + 1, DEFAULT_DOCUMENT_SETTINGS)).toEqual({
      notShared: "size",
    });
    expect(sharingOf("other-file", 1, DEFAULT_DOCUMENT_SETTINGS)).toEqual({
      notShared: "kind",
    });
  });

  it("keeps only Markdown and HTML up to 5 MiB for a server that announces no settings", () => {
    expect(sharingOf("html", 5 * MIB, LEGACY_DOCUMENT_SETTINGS)).toBe("shared");
    expect(
      sharingOf("markdown", 5 * MIB + 1, LEGACY_DOCUMENT_SETTINGS),
    ).toEqual({ notShared: "size" });
    expect(sharingOf("image", 1, LEGACY_DOCUMENT_SETTINGS)).toEqual({
      notShared: "kind",
    });
  });
});

describe("sizeSharingOf", () => {
  it("shares a document of exactly the largest size, and holds back one byte more for its size", () => {
    expect(sizeSharingOf(1000, 1000)).toBe("shared");
    expect(sizeSharingOf(1001, 1000)).toEqual({ notShared: "size" });
  });
});

describe("documentSettingsOf", () => {
  it("keeps the kinds a server announces, in the order of the kinds, Markdown and HTML always among them", () => {
    expect(
      documentSettingsOf({ keptKinds: ["pdf", "image"], maxBytes: 1024 }),
    ).toEqual({
      keptKinds: ["markdown", "html", "image", "pdf"],
      maxBytes: 1024,
    });
  });

  it("drops a kind a later server announces that this release does not know, and keeps its size limit", () => {
    expect(
      documentSettingsOf({
        keptKinds: ["markdown", "html", "video"],
        maxBytes: 200 * MIB,
      }),
    ).toEqual({ keptKinds: ["markdown", "html"], maxBytes: 200 * MIB });
  });
});

describe("documentKindsRead", () => {
  it("reads Markdown and HTML alone for an app that names no kinds, as an app of before the document kinds", () => {
    expect(documentKindsRead(null)).toEqual(["markdown", "html"]);
  });

  it("reads the kinds an app names, and ignores a kind this release does not know", () => {
    expect(documentKindsRead(["pdf", "video", "markdown"])).toEqual([
      "markdown",
      "pdf",
    ]);
  });
});

describe("readsDocument", () => {
  it("reads the document at a path whose kind is among the kinds read", () => {
    expect(readsDocument(["markdown", "html"], "tasks/a/plan.md")).toBe(true);
    expect(readsDocument(["markdown", "html"], "tasks/a/shot.png")).toBe(false);
    expect(readsDocument(["image"], "tasks/a/shot.png")).toBe(true);
  });

  it("never reads a path that names no document", () => {
    expect(readsDocument(["markdown"], "../plan.md")).toBe(false);
  });
});

function documentChange(path: unknown) {
  return { table: "document", row: { path } };
}

describe("readsChange", () => {
  it("reads every change that is not a document, whatever the kinds read", () => {
    expect(readsChange([], { table: "task", row: {} })).toBe(true);
  });

  it("reads the change of a document whose kind is among the kinds read", () => {
    expect(readsChange(["image"], documentChange("tasks/a/shot.png"))).toBe(
      true,
    );
    expect(readsChange(["markdown"], documentChange("tasks/a/shot.png"))).toBe(
      false,
    );
  });

  it("drops a document row that names no document path, even for an app that reads every kind", () => {
    expect(readsChange(DOCUMENT_KINDS, documentChange("tasks/a/.env"))).toBe(
      false,
    );
    expect(readsChange(DOCUMENT_KINDS, documentChange(null))).toBe(false);
  });
});

describe("documentKindOf", () => {
  it.each([
    [".verdikt/tasks/a/plan.md", "markdown"],
    ["docs/REPORT.MD", "markdown"],
    [".verdikt/tasks/a/page.html", "html"],
    ["shot.png", "image"],
    ["shot.PNG", "image"],
    ["photo.jpg", "image"],
    ["photo.jpeg", "image"],
    ["loop.gif", "image"],
    ["still.webp", "image"],
    ["diagram.svg", "image"],
    ["report.pdf", "pdf"],
    ["REPORT.PDF", "pdf"],
    ["notes.txt", "other-file"],
    ["page.htm", "other-file"],
    ["NOTES.markdown", "other-file"],
    ["bundle.zip", "other-file"],
    ["Makefile", "other-file"],
    ["md", "other-file"],
    [".verdikt/tasks/a/.hidden.md", null],
    [".DS_Store", null],
    ["", null],
    ["docs/../plan.md", null],
    ["/etc/plan.md", null],
  ])("names %j as %s", (path, kind) => {
    expect(documentKindOf(path)).toBe(kind);
  });

  it("reads the kind of a file inside a hidden folder by the file alone, since every task folder sits under .verdikt", () => {
    expect(documentKindOf(".verdikt/tasks/a/shot.png")).toBe("image");
  });
});

describe("isTaskDocument", () => {
  it.each([
    ["shot.png", true],
    ["bundle.zip", true],
    [".env", false],
    ["docs//plan.md", false],
  ])("counts %j as a document: %s", (path, counted) => {
    expect(isTaskDocument(path)).toBe(counted);
  });
});

describe("documentPathRefusal", () => {
  it.each([
    ".verdikt/tasks/a/plan.md",
    "docs/guide.html",
    "a.md",
    `${"p".repeat(DOCUMENT_PATH_MAX - 3)}.md`,
  ])("accepts %s", (path) => {
    expect(documentPathRefusal(path)).toBeNull();
  });

  it.each([
    ["", "empty"],
    [`${"p".repeat(DOCUMENT_PATH_MAX - 2)}.md`, "too long"],
    ["/etc/plan.md", "absolute"],
    ["docs\\plan.md", "backslash"],
    ["docs/pl\u0000an.md", "control character"],
    ["docs/pl\nan.md", "control character"],
    ["docs/pl\u007fan.md", "control character"],
    ["docs/%2e%2e/plan.md", "percent-encoded"],
    ["docs%2Fplan.md", "percent-encoded"],
    ["docs%5cplan.md", "percent-encoded"],
    ["docs%00plan.md", "percent-encoded"],
    ["docs//plan.md", "empty segment"],
    ["docs/plan.md/", "empty segment"],
    ["./plan.md", "dot segment"],
    ["docs/../plan.md", "dot segment"],
    ["docs/plan.txt", "not a document"],
  ])("refuses %j as %s", (path, reason) => {
    expect(documentPathRefusal(path)).toBe(reason);
  });
});

const SHARED_PATH_CASES: readonly [string, boolean][] = [
  [".verdikt/tasks/a/plan.md", true],
  ["docs/guide.html", true],
  ["docs/REPORT.MD", true],
  ["notes/résumé #2?.md", true],
  ["docs/50%.md", true],
  ["docs/pl\u0085an.md", true],
  ["docs/pl an.md", true],
  [`${"p".repeat(1021)}.md`, true],
  [`${"p".repeat(1022)}.md`, false],
  ["", false],
  ["/etc/plan.md", false],
  ["docs\\plan.md", false],
  ["docs/pl\u0000an.md", false],
  ["docs/pl\nan.md", false],
  ["docs/pl\u001fan.md", false],
  ["docs/pl\u007fan.md", false],
  ["docs/%2e%2e/plan.md", false],
  ["docs%2Fplan.md", false],
  ["docs%5cplan.md", false],
  ["docs%00plan.md", false],
  ["docs//plan.md", false],
  ["docs/plan.md/", false],
  ["./plan.md", false],
  ["docs/../plan.md", false],
  ["docs/plan.txt", false],
  ["md", false],
];

it.each(SHARED_PATH_CASES)(
  "accepts %j: %s, like parseDocUrl in apps/web (keep this table equal to the one in apps/web/src/lib/doc-link.spec.ts)",
  (path, accepted) => {
    expect(documentPathRefusal(path) === null).toBe(accepted);
  },
);
