import { expect, it } from "vitest";

import {
  fenceKindOf,
  treeLanguageOf,
} from "~/features/reader/lib/markdown/fence-kinds";

it("files a text fence that draws a tree as a tree", () => {
  expect(fenceKindOf({ language: "text", code: "src/\n└── a.ts" })).toBe(
    "tree",
  );
  expect(fenceKindOf({ language: "", code: "│ a" })).toBe("tree");
  expect(fenceKindOf({ language: "", code: "├ a" })).toBe("tree");
});

it.each([
  "+   ├── a.ts",
  "-   └── a.ts",
  "    ├── a.ts",
  "├── libs/\n│   └── a.ts",
  "@@ -1 +1 @@\n+├── a.ts",
])("files a diff fence that draws a tree as a tree: %j", (code) => {
  expect(fenceKindOf({ language: "diff", code })).toBe("tree");
});

it.each(["+const a = 1;", '+const branch = "└──";', "+// a │ b"])(
  "files a diff fence of code as code, glyphs inside its lines included: %j",
  (code) => {
    expect(fenceKindOf({ language: "diff", code })).toBe("code");
  },
);

it("reads a tree as a diff when a line starts with a sign, as text otherwise", () => {
  expect(treeLanguageOf("src/\n+├── a.ts")).toBe("diff");
  expect(treeLanguageOf("src/\n-   └── a.ts")).toBe("diff");
  expect(treeLanguageOf("src/\n├── a-b.ts   + a note")).toBe("text");
});

it("files every other fence as code", () => {
  expect(fenceKindOf({ language: "text", code: "plain" })).toBe("code");
  expect(fenceKindOf({ language: "ts", code: "// └──" })).toBe("code");
});

it("files a mermaid fence as a diagram, even one that draws a tree", () => {
  expect(fenceKindOf({ language: "mermaid", code: "flowchart LR" })).toBe(
    "diagram",
  );
  expect(fenceKindOf({ language: "mermaid", code: "└" })).toBe("diagram");
});
