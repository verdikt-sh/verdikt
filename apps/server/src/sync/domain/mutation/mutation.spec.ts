import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { describe, expect, it } from "vitest";

import { MutationRegistry } from "~/sync/domain/mutation/mutation";

describe("the registry of mutation names", () => {
  const registry = new MutationRegistry(DEFAULT_DOCUMENT_SETTINGS);

  it("refuses a name it does not know, even one an object inherits", () => {
    for (const name of ["task.delete", "toString", "__proto__"]) {
      expect(registry.read(name, {})).toEqual({
        mutation: null,
        refusal: "SYNC.UNKNOWN_MUTATION",
      });
    }
  });

  it("refuses the arguments its reader rejects", () => {
    expect(registry.read("comment.save", { body: "hi" })).toEqual({
      mutation: null,
      refusal: "SYNC.INVALID_ARGUMENTS",
    });
  });

  it("hands a known name with valid arguments to its reader", () => {
    const reading = registry.read("comment.save", {
      id: "01970000-0000-7000-8000-000000000003",
      visibility: "private",
      createdAt: "2026-11-01T10:00:00.000Z",
      updatedAt: "2026-11-01T10:00:00.000Z",
      deletedAt: null,
      threadId: "01970000-0000-7000-8000-000000000002",
      body: "Looks good",
      editedAt: null,
    });
    expect(reading.refusal).toBeNull();
    expect(reading.mutation?.name).toBe("comment.save");
  });
});
