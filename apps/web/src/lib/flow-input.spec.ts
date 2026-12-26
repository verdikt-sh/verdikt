import { expect, it } from "vitest";

import {
  asksValue,
  inputNeedLabel,
  inputNeedOf,
  inputTypeWords,
  inputValueWords,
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

it("says the type of an input in plain words, with its choices", () => {
  const free = { options: [], many: false };
  expect(inputTypeWords({ ...free, types: ["prompt"] })).toBe("Long text");
  expect(inputTypeWords({ ...free, types: ["switch"] })).toBe("On or off");
  expect(inputTypeWords({ ...free, types: ["url", "text"] })).toBe(
    "Link or text",
  );
  const sizes = { types: ["choice" as const], options: ["small", "large"] };
  expect(inputTypeWords({ ...sizes, many: false })).toBe("One of small, large");
  expect(inputTypeWords({ ...sizes, many: true })).toBe("Any of small, large");
});

it("says the default of an on or off input as On or Off, and any other as written", () => {
  expect(inputValueWords({ types: ["switch"] }, "true")).toBe("On");
  expect(inputValueWords({ types: ["switch"] }, "false")).toBe("Off");
  expect(inputValueWords({ types: ["text"] }, "true")).toBe("true");
});

it("shows the default of a skill input as a command", () => {
  const input = { types: ["skill" as const], options: [], many: false };

  expect(inputTypeWords(input)).toBe("Skill");
  expect(inputValueWords(input, "retitle")).toBe("/retitle");
  expect(inputValueWords(input, "/retitle")).toBe("/retitle");
});
