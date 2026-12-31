import { FRICTIONS_REFUSALS } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.catalog";
import { expect, it } from "vitest";

it("tells a batch of frictions the server refused as invalid", () => {
  expect(FRICTIONS_REFUSALS.invalid()).toEqual({ value: "invalid" });
});
