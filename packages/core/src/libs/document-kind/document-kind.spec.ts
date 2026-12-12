import {
  DOCUMENT_KINDS,
  sameDocumentSettings,
} from "@repo/core/libs/document-kind/document-kind";
import { DOCUMENT_KINDS as CONTRACT_DOCUMENT_KINDS } from "@repo/server-contract/document-path";
import { describe, expect, it } from "vitest";

describe("document kinds", () => {
  it("are the kinds the server contract names", () => {
    expect(DOCUMENT_KINDS).toEqual(CONTRACT_DOCUMENT_KINDS);
  });
});

describe("sameDocumentSettings", () => {
  it("compares the size limit and the kept kinds, whatever their order", () => {
    const settings = { keptKinds: ["markdown", "pdf"], maxBytes: 5 } as const;
    const same = (keptKinds: readonly string[], maxBytes: number) =>
      sameDocumentSettings(
        { ...settings, keptKinds: [...settings.keptKinds] },
        {
          keptKinds: DOCUMENT_KINDS.filter((kind) =>
            keptKinds.includes(kind),
          ).toReversed(),
          maxBytes,
        },
      );

    expect(same(["markdown", "pdf"], 5)).toBe(true);
    expect(same(["markdown", "pdf"], 6)).toBe(false);
    expect(same(["markdown", "image"], 5)).toBe(false);
    expect(same(["markdown"], 5)).toBe(false);
  });
});
