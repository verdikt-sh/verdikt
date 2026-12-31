import {
  CHUNK_REFUSALS,
  DELETION_REFUSALS,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.catalog";
import { describe, expect, it } from "vitest";

describe("what a refusal means to the conversation upload", () => {
  it.each(["hash-mismatch", "too-large", "conflict", "store-full"] as const)(
    "tells a chunk refused as %s by that name",
    (reason) => {
      expect(CHUNK_REFUSALS[reason]()).toEqual({ value: reason });
    },
  );

  it("tells a deletion the server could not finish as unfinished", () => {
    expect(DELETION_REFUSALS.unfinished()).toEqual({ value: "unfinished" });
  });
});
