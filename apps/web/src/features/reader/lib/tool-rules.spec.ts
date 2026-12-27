import { expect, it } from "vitest";

import { toolRulesOf } from "~/features/reader/lib/tool-rules";

it("finds the lines of a tool header that name its secrets and say when it asks", () => {
  expect(
    toolRulesOf(
      "#!/usr/bin/env bash\n# Add a client.\n#\n# secrets: [MY_API_KEY]\n# confirm: true\n\necho done\n",
    ),
  ).toEqual({ from: 4, to: 5 });
  expect(toolRulesOf("// Read a video.\n// confirm: once\n")).toEqual({
    from: 2,
    to: 2,
  });
});

it("leaves out a comment further down, which is not in the header", () => {
  expect(
    toolRulesOf("# Find a client.\n\nprint(1)\n# confirm: true\n"),
  ).toBeNull();
});

it("finds nothing in a script without a header", () => {
  expect(toolRulesOf("echo done\n")).toBeNull();
  expect(toolRulesOf("")).toBeNull();
});
