import { describe, expect, it } from "vitest";

import { writeToolInputSchema } from "./task.contract.js";

const ASKED = {
  id: "0193f5a0-7c1e-7a00-8000-000000000001",
  repoId: null,
  request: "Search by email too",
  session: {
    id: "0193f5a0-7c1e-7a00-8000-000000000002",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  },
};
const LONG = `clients/${"a".repeat(64)}`;

describe("writeToolInputSchema", () => {
  it.each([
    { purpose: "new", name: "clients/search", isTaken: true },
    { purpose: "new", name: LONG, isTaken: false },
    { purpose: "change", name: LONG, isTaken: true },
    { purpose: "change", name: "", isTaken: false },
  ])(
    "limits the length of a new name only: $purpose $name",
    ({ purpose, name, isTaken }) => {
      expect(
        writeToolInputSchema.safeParse({ ...ASKED, purpose, name }).success,
      ).toBe(isTaken);
    },
  );
});
