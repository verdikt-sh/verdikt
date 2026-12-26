import { describe, expect, it } from "vitest";

import {
  absoluteVariantDirOf,
  filedDocumentIn,
  isPathSegment,
  isVariantDir,
  namesAVariant,
  playedRunIn,
  playedRunKeyOf,
  runDocumentsOf,
  RUN_DOCUMENTS,
  VARIANT_START_FOLDER,
  variantDirIn,
  variantDirOf,
  variantDocumentsOf,
  variantPathOf,
  variantStepDirOf,
  variantStepIn,
  withoutNumber,
  withVariant,
} from "./variant-path.js";

const STEP = ".verdikt/runs/run-1/implement";

describe("the folder of a variant, written and read back", () => {
  it.each([
    [
      { key: "run-1", folder: "implement", slug: "careful" },
      ".verdikt/runs/run-1/implement",
      ".verdikt/runs/run-1/implement/careful",
    ],
    [
      { key: "fix-login", folder: "implement.2", slug: "terse" },
      ".verdikt/runs/fix-login/implement.2",
      ".verdikt/runs/fix-login/implement.2/terse",
    ],
  ])("writes %j as %s/<slug> and reads it back", (parts, step, dir) => {
    expect(variantStepDirOf(parts)).toBe(step);
    expect(variantDirOf(parts)).toBe(dir);
    expect(variantDirIn(dir)).toEqual(parts);
    expect(variantPathOf(`${dir}/plan.md`)?.step).toBe(step);
  });

  it("writes the folder of a variant inside a worktree", () => {
    expect(
      absoluteVariantDirOf("/worktrees/fix-login", {
        key: "run-1",
        folder: "implement",
        slug: "careful",
      }),
    ).toBe(`/worktrees/fix-login/${STEP}/careful`);
  });

  it("writes the starting point beside the variants but never reads it as one", () => {
    const start = variantDirOf({
      key: "run-1",
      folder: "implement",
      slug: VARIANT_START_FOLDER,
    });

    expect(start).toBe(`${STEP}/start`);
    expect(variantDirIn(start)).toBeNull();
    expect(variantPathOf(`${start}/plan.md`)).toBeNull();
  });
});

describe("namesAVariant", () => {
  it.each([
    [{ key: "run-1", folder: "implement", slug: "careful" }, true],
    [{ key: "run-1", folder: "implement", slug: VARIANT_START_FOLDER }, false],
    [{ key: "run-1", folder: "implement", slug: ".." }, false],
    [{ key: "run-1", folder: "", slug: "careful" }, false],
    [{ key: "run/1", folder: "implement", slug: "careful" }, false],
  ])("says whether %j names a variant's folder: %s", (dir, names) => {
    expect(namesAVariant(dir)).toBe(names);
  });
});

describe("variantPathOf", () => {
  it.each([
    [
      `${STEP}/careful/`,
      { key: "run-1", folder: "implement", slug: "careful", file: null },
    ],
    [
      `${STEP}/careful/plan.md`,
      { key: "run-1", folder: "implement", slug: "careful", file: "plan.md" },
    ],
    [
      `${STEP}.2/terse/documents/plan.md`,
      {
        key: "run-1",
        folder: "implement.2",
        slug: "terse",
        file: "documents/plan.md",
      },
    ],
  ])("reads the step, the variant and the file of %s", (path, parts) => {
    expect(variantPathOf(path)).toEqual({
      ...parts,
      step: `.verdikt/runs/${parts.key}/${parts.folder}`,
    });
  });

  it.each([
    "src/app.ts",
    ".verdikt/runs/run-1/implement/",
    `${STEP}/start/plan.md`,
    `${STEP}/start/`,
    `${STEP}/careful`,
    `${STEP}/../plan.md`,
    `${STEP}/careful/../../../../state.json`,
    `${STEP}/careful/docs//plan.md`,
  ])(
    "reads nothing in %s, outside a variant's folder or in the start",
    (path) => {
      expect(variantPathOf(path)).toBeNull();
    },
  );
});

it("reads a variant's folder with or without its last slash, and nothing deeper", () => {
  const careful = { key: "run-1", folder: "implement", slug: "careful" };

  expect(variantDirIn(`${STEP}/careful`)).toEqual(careful);
  expect(variantDirIn(`${STEP}/careful/`)).toEqual(careful);
  expect(variantDirIn(`${STEP}/careful/plan.md`)).toBeNull();
  expect(variantDirIn(`${STEP}/start`)).toBeNull();
  expect(variantDirIn("docs")).toBeNull();
});

it("reads the folder of a variant step, and nothing above or below it", () => {
  expect(variantStepIn(STEP)).toEqual({ key: "run-1", folder: "implement" });
  for (const path of [
    `${STEP}/careful`,
    `${STEP}/`,
    ".verdikt/runs/run-1",
    ".verdikt/runs/run-1/..",
    "docs/run-1/implement",
  ]) {
    expect(variantStepIn(path)).toBeNull();
  }
});

it("tells a variant's changes tab from a file of the variant", () => {
  expect(isVariantDir(`${STEP}/careful/`)).toBe(true);
  expect(isVariantDir(`${STEP}/careful/plan.md`)).toBe(false);
  expect(isVariantDir("docs/")).toBe(false);
});

it("points the same file, or the changes tab, at another variant", () => {
  expect(withVariant(`${STEP}/careful/plan.md`, "terse")).toBe(
    `${STEP}/terse/plan.md`,
  );
  expect(withVariant(`${STEP}/careful/`, "terse")).toBe(`${STEP}/terse/`);
  expect(withVariant("src/app.ts", "terse")).toBeNull();
});

it.each([
  ["careful", true],
  ["terse.2", true],
  ["", false],
  [".", false],
  ["..", false],
  ["a/b", false],
])("takes %j as one path segment: %s", (segment, taken) => {
  expect(isPathSegment(segment)).toBe(taken);
});

it.each([
  ["variants/careful/plan.md", { key: null, slug: "careful", file: "plan.md" }],
  [
    "variants/careful@r2/plan.md",
    { key: "r2", slug: "careful", file: "plan.md" },
  ],
  ["variants/me@home/plan.md", { key: null, slug: "me@home", file: "plan.md" }],
  ["plan.md", null],
  ["variants/plan.md", null],
  ["variants/careful/deep/plan.md", null],
  ["notes/careful/plan.md", null],
])(
  "reads the variant a document of the task folder is filed under: %s",
  (name, filed) => {
    expect(filedDocumentIn(name)).toEqual(filed);
  },
);

it.each([
  [{ key: "r1", slug: "terse" }, "variants/terse", null],
  [{ key: "r12", slug: "terse" }, "variants/terse@r12", "r12"],
])(
  "files the documents of the variant %o in %s, and reads its run back",
  (variant, folder, key) => {
    expect(variantDocumentsOf(variant)).toBe(folder);
    expect(filedDocumentIn(`${folder}/plan.md`)).toEqual({
      key,
      slug: "terse",
      file: "plan.md",
    });
  },
);

it.each([
  ["r2", { key: "r2", beforeRestart: null }],
  ["r2-1", { key: "r2", beforeRestart: 1 }],
])("names a run, or what it was before a restart: %s", (name, played) => {
  expect(playedRunKeyOf(played)).toBe(name);
  expect(playedRunIn(name)).toEqual(played);
  expect(filedDocumentIn(`${runDocumentsOf(name)}/plan.md`)).toEqual({
    key: name,
    slug: RUN_DOCUMENTS,
    file: "plan.md",
  });
});

it("reads no run in another name", () => {
  expect(playedRunIn("0190a3c2-7b1e-7c00-8000-000000000001")).toBeNull();
});

it("files the documents of a run left apart from those of its variants, and reads its run back", () => {
  expect(runDocumentsOf("r1")).toBe("variants/_run@r1");
  expect(filedDocumentIn(`${runDocumentsOf("r1")}/plan.md`)).toEqual({
    key: "r1",
    slug: RUN_DOCUMENTS,
    file: "plan.md",
  });
});

it.each([
  ["plan-2.md", "plan.md"],
  ["plan-12", "plan"],
  ["plan.md", "plan.md"],
  ["2026-plan.md", "2026-plan.md"],
])("reads the name %s without its number as %s", (name, plain) => {
  expect(withoutNumber(name)).toBe(plain);
});
