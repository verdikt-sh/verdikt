import { expect, it } from "vitest";

import { changedFilesLine, shownApproval } from "~/lib/tool-approval";

it("shows what is approved from the first line of the script, with each helper under its name", () => {
  expect(shownApproval("--- add.sh\nrun()\n\n--- _api.sh\ncurl api\n")).toBe(
    "run()\n\n--- _api.sh\ncurl api\n",
  );
});

it("shows nothing of an empty script", () => {
  expect(shownApproval("--- add.sh\n")).toBe("");
});

it.each([
  { files: ["add.sh"], line: null },
  { files: [], line: null },
  { files: ["_api.sh"], line: "In _api.sh" },
  { files: ["add.sh", "_api.sh"], line: "In add.sh and _api.sh" },
  {
    files: ["add.sh", "_new.sh", "_old.sh"],
    line: "In add.sh, _new.sh and _old.sh",
  },
])("says $line when $files changed", ({ files, line }) => {
  expect(changedFilesLine({ script: "add.sh", files })).toBe(line);
});
