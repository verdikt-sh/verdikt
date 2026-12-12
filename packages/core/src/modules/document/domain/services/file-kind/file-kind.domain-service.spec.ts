import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import { documentKindOf } from "@repo/server-contract/document-path";
import { describe, expect, it } from "vitest";

const service = new FileKindDomainService();

const kinds = {
  of: (path: string, head: Uint8Array) =>
    service.of({ path, head, kind: documentKindOf(path) }),
  text: (head: Uint8Array) => service.text(head),
};

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("FileKindDomainService", () => {
  describe("the kind of a file", () => {
    it.each([
      ["plan.md", "markdown"],
      ["docs/PLAN.MD", "markdown"],
      ["page.html", "html"],
      ["src/app.ts", "text"],
      ["Makefile", "text"],
      [".env", "text"],
    ])("of %s, written as text, is %s", (path, kind) => {
      expect(kinds.of(path, bytes("# Hello, é"))).toBe(kind);
    });

    it("is other for an image or a PDF, an SVG written as text included, so the text reader leaves them to their own reader", () => {
      expect(kinds.of("diagram.svg", bytes("<svg></svg>"))).toBe("other");
      expect(kinds.of("report.pdf", bytes("%PDF-1.7"))).toBe("other");
    });

    it("is other for a known binary extension, whatever it holds", () => {
      expect(kinds.of("logo.png", bytes("plain text"))).toBe("other");
      expect(kinds.of("archive.ZIP", bytes("plain text"))).toBe("other");
    });

    it("is other for a file with a NUL or bytes that are not UTF-8, its extension aside", () => {
      expect(kinds.of("data.ts", new Uint8Array([0x61, 0x00, 0x62]))).toBe(
        "other",
      );
      expect(kinds.of("plan.md", new Uint8Array([0x61, 0xff, 0x62]))).toBe(
        "other",
      );
      expect(kinds.of("page.html", new Uint8Array([0x00]))).toBe("other");
    });

    it("stays text when the head cuts a character in two at its end", () => {
      const cut = bytes("abc é").subarray(0, 5);

      expect(kinds.of("notes.txt", cut)).toBe("text");
      expect(kinds.of("notes.txt", new Uint8Array([0xc3, 0x61]))).toBe("other");
    });

    it("is text for an empty file", () => {
      expect(kinds.of("empty.txt", new Uint8Array())).toBe("text");
    });
  });

  describe("the text of a file", () => {
    it("is its bytes read as UTF-8", () => {
      expect(kinds.text(bytes("# Plan\n\nÉté"))).toBe("# Plan\n\nÉté");
    });

    it("is none for bytes that are not UTF-8, or that end in a cut character", () => {
      expect(kinds.text(new Uint8Array([0x61, 0xff]))).toBeNull();
      expect(kinds.text(bytes("é").subarray(0, 1))).toBeNull();
    });
  });
});
