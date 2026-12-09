import {
  readVisibility,
  VISIBILITY,
} from "@repo/core/libs/visibility/visibility";
import { VISIBILITY as STORED_VISIBILITY } from "@repo/db/synced-table/synced-table";
import { describe, expect, it } from "vitest";

describe("visibility", () => {
  it("names the same values as the visibility column the database checks", () => {
    expect(VISIBILITY).toEqual(STORED_VISIBILITY);
  });

  it("reads a value it does not know as private", () => {
    expect(readVisibility("organization")).toBe("organization");
    expect(readVisibility("public")).toBe("private");
  });
});
