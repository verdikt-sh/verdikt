import type { ToolInput } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  commandOf,
  flowStepOf,
  folderOf,
  ownNameOf,
  rangeText,
} from "~/features/tools/lib/tool-text";

function input(name: string, more: Partial<ToolInput> = {}): ToolInput {
  return {
    name,
    type: "text",
    required: true,
    default: null,
    options: [],
    min: null,
    max: null,
    many: false,
    description: null,
    ...more,
  };
}

it("splits the name of a tool into its folder and its own name, and tells a tool in no folder", () => {
  expect(folderOf("videos/search")).toBe("videos");
  expect(folderOf("videos/public/search")).toBe("videos/public");
  expect(folderOf("search")).toBeNull();
  expect(ownNameOf("videos/public/search")).toBe("search");
  expect(ownNameOf("search")).toBe("search");
});

it("writes the command of a tool with the inputs it needs, and a switch without a value", () => {
  expect(
    commandOf({
      name: "reports/publish",
      inputs: [
        input("report", { type: "file" }),
        input("notify", { type: "switch" }),
        input("title", { required: false }),
      ],
    }),
  ).toBe(
    '"$VERDIKT_COMMAND" tool run reports/publish --report <report> --notify',
  );
});

it("quotes a name the shell would cut, in the command of a tool", () => {
  expect(commandOf({ name: "my videos/it's $new", inputs: [] })).toBe(
    String.raw`"$VERDIKT_COMMAND" tool run 'my videos/it'\''s $new'`,
  );
});

it("writes the step of a flow that runs a tool, with a value for each input it needs", () => {
  expect(
    flowStepOf({
      name: "clients/find",
      inputs: [input("name"), input("email", { required: false })],
    }),
  ).toBe("- tool: clients/find\n  with:\n    name: ${{ inputs.name }}\n");
  expect(flowStepOf({ name: "videos/fetch", inputs: [] })).toBe(
    "- tool: videos/fetch\n",
  );
});

it("says the limits of a number, whichever are there", () => {
  expect(rangeText({ min: 1, max: 100 })).toBe("From 1 to 100");
  expect(rangeText({ min: 0, max: null })).toBe("At least 0");
  expect(rangeText({ min: null, max: 9 })).toBe("At most 9");
  expect(rangeText({ min: null, max: null })).toBeNull();
});
