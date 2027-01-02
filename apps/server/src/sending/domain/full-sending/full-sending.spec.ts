import { SEND_KINDS, type SendKind } from "@repo/server-contract/send-rule";
import { describe, expect, it } from "vitest";

import type { StoredKindName } from "~/storage/storage.service";

import { fullSending } from "./full-sending";

function full(...kinds: StoredKindName[]): SendKind[] {
  return fullSending({ isEverything: false, kinds });
}

describe("fullSending", () => {
  it("stops the conversations and their side files together", () => {
    expect(full("conversations")).toEqual(["conversations", "side"]);
  });

  it("stops the documents for their own kind, not for their replaced content", () => {
    expect(full("documents", "replaced-documents")).toEqual(["documents"]);
    expect(full("replaced-documents")).toEqual([]);
  });

  it("stops everything that is sent once deleting would not make room", () => {
    expect(fullSending({ isEverything: true, kinds: [] })).toEqual(SEND_KINDS);
  });

  it("stops nothing for the comments, which are always sent", () => {
    expect(full("comments")).toEqual([]);
  });
});
