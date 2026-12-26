import { describe, expect, it } from "vitest";

import {
  checkedPathsSchema,
  checkPathsInputSchema,
  documentListChangeSchema,
  documentListSchema,
  documentPathInputSchema,
  fileReadSchema,
  readDocumentInputSchema,
  readWorktreeFileInputSchema,
  watchDocumentListInputSchema,
  watchWorktreeFilesInputSchema,
  worktreeFileListSchema,
} from "./document.contract.js";

const TASK_ID = "01890a5d-ac96-774b-bcce-b302099a8058";

const CONTENT = {
  kind: "markdown",
  size: 6,
  modifiedAt: "2026-11-10T08:00:00.000Z",
  content: "# Plan",
  fingerprint: "1ee55b7a",
  tooLarge: false,
} as const;

describe("the inputs that name a file", () => {
  it.each([
    ["readDocumentInputSchema", readDocumentInputSchema, "name"],
    ["readWorktreeFileInputSchema", readWorktreeFileInputSchema, "path"],
  ] as const)(
    "%s takes a name of 1 to 1 024 characters, and no other",
    (_name, schema, field) => {
      const of = (value: string) =>
        schema.safeParse({ taskId: TASK_ID, [field]: value }).success;

      expect(of("x")).toBe(true);
      expect(of("x".repeat(1024))).toBe(true);
      expect(of("")).toBe(false);
      expect(of("x".repeat(1025))).toBe(false);
      expect(
        schema.safeParse({ taskId: "not-a-task", [field]: "x" }).success,
      ).toBe(false);
    },
  );
});

function takesPaths(paths: string[]): boolean {
  return checkPathsInputSchema.safeParse({ taskId: TASK_ID, paths }).success;
}

describe("checkPathsInputSchema", () => {
  it("takes up to 500 paths of 1 to 1 024 characters", () => {
    expect(takesPaths([])).toBe(true);
    expect(takesPaths(Array.from({ length: 500 }, () => "src/app.ts"))).toBe(
      true,
    );
    expect(takesPaths(Array.from({ length: 501 }, () => "src/app.ts"))).toBe(
      false,
    );
    expect(takesPaths([""])).toBe(false);
    expect(takesPaths(["x".repeat(1025)])).toBe(false);
  });
});

describe("the outputs about a file", () => {
  it("read a file's content, or none for a file that is not there", () => {
    expect(fileReadSchema.safeParse(CONTENT).success).toBe(true);
    expect(fileReadSchema.safeParse(null).success).toBe(true);
    expect(
      fileReadSchema.safeParse({
        ...CONTENT,
        kind: "other",
        content: null,
        fingerprint: null,
      }).success,
    ).toBe(true);
  });

  it("refuse a field they do not name, or a kind they do not know", () => {
    expect(
      fileReadSchema.safeParse({ ...CONTENT, path: "/Users/someone/a.md" })
        .success,
    ).toBe(false);
    expect(
      fileReadSchema.safeParse({ ...CONTENT, kind: "binary" }).success,
    ).toBe(false);
    expect(
      checkedPathsSchema.safeParse({
        paths: [{ path: "a.md", kind: null, absolute: "/a.md" }],
      }).success,
    ).toBe(false);
  });
});

function after(value: number): boolean {
  return watchDocumentListInputSchema.safeParse({
    taskId: TASK_ID,
    after: value,
  }).success;
}

describe("the stream of a task's documents", () => {
  const DOCUMENT = {
    name: "plan.md",
    path: ".verdikt/tasks/plan/plan.md",
    kind: "markdown",
    title: "Plan",
    excerpt: "A bucket per key.",
    modifiedAt: "2026-11-10T08:00:00.000Z",
    initialPrompt: false,
    fingerprint: null,
  } as const;

  it("starts after a cursor that is a whole number from 0", () => {
    expect(after(0)).toBe(true);
    expect(after(12)).toBe(true);
    expect(after(-1)).toBe(false);
    expect(after(1.5)).toBe(false);
  });

  it("carries the whole list with the cursor to start after, and no other field", () => {
    expect(
      documentListChangeSchema.safeParse({
        documents: [DOCUMENT],
        variantDocuments: [],
        next: 3,
      }).success,
    ).toBe(true);
    expect(
      documentListChangeSchema.safeParse({
        documents: [DOCUMENT],
        variantDocuments: [],
        next: 3,
        folder: "/Users/someone/platform/.verdikt/tasks/plan",
      }).success,
    ).toBe(false);
  });
});

describe("the list of a task's documents", () => {
  const PLAN = {
    name: "plan.md",
    path: ".verdikt/tasks/plan/plan.md",
    kind: "markdown",
    title: "Plan",
    excerpt: "",
    modifiedAt: "2026-11-10T08:00:00.000Z",
    initialPrompt: false,
    fingerprint: null,
  } as const;

  it("carries each document of the task folder with its path", () => {
    expect(
      documentListSchema.safeParse({
        documents: [PLAN],
        variantDocuments: [PLAN],
      }).success,
    ).toBe(true);
  });

  it("refuses a document without a path, and a list or a document with a field it does not name", () => {
    const { path: _path, ...withoutPath } = PLAN;

    expect(
      documentListSchema.safeParse({
        documents: [withoutPath],
        variantDocuments: [],
      }).success,
    ).toBe(false);
    expect(
      documentListSchema.safeParse({
        documents: [{ ...PLAN, addedAt: "2026-11-12T08:00:00.000Z" }],
        variantDocuments: [],
      }).success,
    ).toBe(false);
    expect(
      documentListSchema.safeParse({
        documents: [PLAN],
        variantDocuments: [PLAN],
        offers: [],
      }).success,
    ).toBe(false);
  });
});

describe("the input that names a document of a task", () => {
  it("names a task and a path of at most 1024 characters", () => {
    expect(
      documentPathInputSchema.safeParse({
        taskId: TASK_ID,
        path: "docs/rate-limits.md",
      }).success,
    ).toBe(true);
    expect(
      documentPathInputSchema.safeParse({ taskId: TASK_ID, path: "" }).success,
    ).toBe(false);
    expect(
      documentPathInputSchema.safeParse({
        taskId: TASK_ID,
        path: "a".repeat(1025),
      }).success,
    ).toBe(false);
    expect(
      documentPathInputSchema.safeParse({ taskId: "1", path: "a.md" }).success,
    ).toBe(false);
  });
});

describe("the files of a worktree", () => {
  it("are watched after a cursor that is a whole number from 0", () => {
    expect(
      watchWorktreeFilesInputSchema.safeParse({ taskId: TASK_ID, after: 0 })
        .success,
    ).toBe(true);
    expect(
      watchWorktreeFilesInputSchema.safeParse({ taskId: TASK_ID, after: -1 })
        .success,
    ).toBe(false);
  });

  it("carry relative paths, whether the list was cut, the cursor, and no other field", () => {
    const list = { files: ["src/a.ts"], truncated: true, next: 4 };

    expect(worktreeFileListSchema.safeParse(list).success).toBe(true);
    expect(
      worktreeFileListSchema.safeParse({
        ...list,
        root: "/Users/someone/platform",
      }).success,
    ).toBe(false);
  });
});
