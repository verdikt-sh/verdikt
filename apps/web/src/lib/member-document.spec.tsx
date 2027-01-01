import type { MemberDocument } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  firstNameOf,
  memberDocumentsOf,
  openCommentsOf,
  toDocuments,
} from "~/lib/member-document";

function memberDocument(
  path: string,
  fields: Partial<MemberDocument> = {},
): MemberDocument {
  return {
    id: `id-${path}`,
    path,
    kind: "markdown",
    size: 120,
    updatedAt: "2026-11-24T10:00:00.000Z",
    openComments: 0,
    title: null,
    excerpt: null,
    keeping: null,
    ...fields,
  };
}

describe("toDocuments", () => {
  it("makes a document of a member's document, read on this device", () => {
    expect(
      toDocuments([
        memberDocument("docs/plan.md", {
          title: "Plan",
          excerpt: "Two phases.",
          updatedAt: "2026-11-23T08:00:00.000Z",
        }),
      ]),
    ).toEqual([
      {
        name: "plan.md",
        path: "docs/plan.md",
        kind: "markdown",
        title: "Plan",
        excerpt: "Two phases.",
        modifiedAt: "2026-11-23T08:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
    ]);
  });

  it("names a document not on this device yet by its file, with no excerpt", () => {
    expect(toDocuments([memberDocument("research.md")])).toEqual([
      expect.objectContaining({ title: "research.md", excerpt: "" }),
    ]);
  });

  it("keeps the kind the host gives each document, an image and a PDF included", () => {
    expect(
      toDocuments([
        memberDocument("saml-flow.html", { kind: "html" }),
        memberDocument("diagram.png", { kind: "image" }),
        memberDocument("spec.pdf", { kind: "pdf" }),
      ]).map(({ path, kind }) => [path, kind]),
    ).toEqual([
      ["diagram.png", "image"],
      ["saml-flow.html", "html"],
      ["spec.pdf", "pdf"],
    ]);
  });

  it("puts the most recent first, the initial prompt like any other", () => {
    const documents = toDocuments([
      memberDocument("old.md", { updatedAt: "2026-11-20T10:00:00.000Z" }),
      memberDocument("new.md", { updatedAt: "2026-11-24T10:00:00.000Z" }),
      memberDocument("task.md", { updatedAt: "2026-11-21T10:00:00.000Z" }),
      memberDocument("mid.md", { updatedAt: "2026-11-22T10:00:00.000Z" }),
    ]);

    expect(
      documents.map(({ path, initialPrompt }) => [path, initialPrompt]),
    ).toEqual([
      ["new.md", false],
      ["mid.md", false],
      ["task.md", true],
      ["old.md", false],
    ]);
  });

  it("takes the task.md right in the member task's folder for the initial prompt, as the server names it", () => {
    expect(
      toDocuments([
        memberDocument(".verdikt/tasks/sso/plan.md"),
        memberDocument(".verdikt/tasks/sso/task.md"),
      ]).map(({ path, initialPrompt }) => [path, initialPrompt]),
    ).toEqual([
      [".verdikt/tasks/sso/plan.md", false],
      [".verdikt/tasks/sso/task.md", true],
    ]);
  });

  it("does not take a task.md in a folder for the initial prompt", () => {
    expect(
      toDocuments([
        memberDocument("notes/task.md"),
        memberDocument(".verdikt/tasks/sso/notes/task.md"),
      ]).map(({ initialPrompt }) => initialPrompt),
    ).toEqual([false, false]);
  });
});

describe("memberDocumentsOf", () => {
  it("gives a document of several variants one row, told by its folders", () => {
    const folder = ".verdikt/tasks/sso";
    const [plan, ...others] = memberDocumentsOf([
      memberDocument(`${folder}/variants/careful/plan.md`, { openComments: 1 }),
      memberDocument(`${folder}/plan.md`),
    ]);

    expect(others).toEqual([]);
    expect(plan?.name).toBe("plan.md");
    expect(
      plan?.versions.map(({ path, label, openComments }) => [
        path,
        label,
        openComments,
      ]),
    ).toEqual([
      [`${folder}/plan.md`, "Current", 0],
      [`${folder}/variants/careful/plan.md`, "Run 1 · careful", 1],
    ]);
  });
});

describe("openCommentsOf", () => {
  it("counts the open comments of each document by its path", () => {
    expect(
      openCommentsOf([
        memberDocument("plan.md", { openComments: 4 }),
        memberDocument("task.md"),
      ]),
    ).toEqual(
      new Map([
        ["plan.md", 4],
        ["task.md", 0],
      ]),
    );
  });
});

describe("firstNameOf", () => {
  it("takes the first word of a full name", () => {
    expect(firstNameOf("Léa Moreau")).toBe("Léa");
    expect(firstNameOf("  Jean-Paul  de la Tour ")).toBe("Jean-Paul");
  });

  it("keeps a one-word name whole", () => {
    expect(firstNameOf("Léa")).toBe("Léa");
  });
});
