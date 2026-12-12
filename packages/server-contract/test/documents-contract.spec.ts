import { describe, expect, it } from "vitest";

import { DOCUMENT_UPLOAD_CEILING_BYTES } from "../src/document-path.js";
import {
  documentReadInputSchema,
  documentSettingsSchema,
  documentUploadInputSchema,
} from "../src/documents.contract.js";
import { pullInputSchema } from "../src/sync.contract.js";

describe("documentSettingsSchema", () => {
  it("reads the settings of a later server, with a kind this release does not know and a limit above its ceiling", () => {
    expect(
      documentSettingsSchema.safeParse({
        keptKinds: ["markdown", "html", "video"],
        maxBytes: DOCUMENT_UPLOAD_CEILING_BYTES * 2,
      }).success,
    ).toBe(true);
  });

  it("refuses a size limit below zero", () => {
    expect(
      documentSettingsSchema.safeParse({ keptKinds: [], maxBytes: -1 }).success,
    ).toBe(false);
  });
});

describe("the kinds an app names", () => {
  it("takes a kind this release does not know, which a later app may name", () => {
    expect(
      documentReadInputSchema.safeParse({
        id: "0190a3c2-7b1e-7c00-8000-0000000000e1",
        kinds: ["markdown", "video"],
      }).success,
    ).toBe(true);
    expect(
      pullInputSchema.safeParse({ after: 0, kinds: ["markdown", "video"] })
        .success,
    ).toBe(true);
  });

  it("leaves the kinds unnamed for an app of before the document kinds", () => {
    expect(pullInputSchema.parse({ after: 0 })).not.toHaveProperty("kinds");
  });
});

describe("the kind of one document", () => {
  const { query } = documentUploadInputSchema.shape;
  const hash = "a".repeat(64);

  it("reads as another file a kind this release does not know", () => {
    expect(query.parse({ hash, kind: "video" })).toEqual({
      hash,
      kind: "other-file",
    });
  });

  it("is left unnamed by an app of before the document kinds", () => {
    expect(query.parse({ hash }).kind).toBeUndefined();
  });
});
