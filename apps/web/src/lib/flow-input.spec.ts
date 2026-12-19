import { expect, it } from "vitest";

import {
  asksValue,
  inputNeedLabel,
  inputNeedOf,
  inputTypeOf,
} from "~/lib/flow-input";

it("says an input with no default is required or optional, as the flow declares it", () => {
  expect(inputNeedLabel(inputNeedOf({ required: true, default: null }))).toBe(
    "required",
  );
  expect(inputNeedLabel(inputNeedOf({ required: false, default: null }))).toBe(
    "optional",
  );
});

it("says a required input with a default fills itself, as the New task form treats it", () => {
  expect(inputNeedLabel(inputNeedOf({ required: true, default: "main" }))).toBe(
    "default main",
  );
  expect(asksValue({ required: true, default: "main" })).toBe(false);
  expect(asksValue({ required: true, default: "" })).toBe(true);
});

it("gives one type alone, and several as a list", () => {
  expect(inputTypeOf({ types: ["prompt"] })).toBe("prompt");
  expect(inputTypeOf({ types: ["url", "text"] })).toBe("[url, text]");
});
