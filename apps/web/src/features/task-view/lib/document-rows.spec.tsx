import type { Document } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { ofOneVersion } from "~/__tests__/versioned-documents";
import {
  columnsFor,
  type DocumentLayoutRow,
  toDocumentRows,
} from "~/features/task-view/lib/document-rows";
import type { VersionedDocument } from "~/lib/document-versions";

function document(name: string): Document {
  return {
    name,
    path: `.verdikt/tasks/fix-the-login/${name}`,
    kind: "markdown",
    title: name,
    excerpt: "",
    modifiedAt: "2026-11-15T10:00:00.000Z",
    initialPrompt: false,
    fingerprint: null,
  };
}

const FIVE = ofOneVersion(
  ["task.md", "a.md", "b.md", "c.md", "d.md"].map(document),
);

function pathOf({ front }: VersionedDocument): string {
  return front.path;
}

function shapeOf(rows: readonly DocumentLayoutRow<VersionedDocument>[]) {
  return rows.map((row) =>
    row.documents.map(({ document: { name }, position }) => [name, position]),
  );
}

describe("columnsFor", () => {
  it("fits as many 260 px cards with their 12 px gaps as the width holds, one at least", () => {
    expect(columnsFor(0)).toBe(1);
    expect(columnsFor(259)).toBe(1);
    expect(columnsFor(531)).toBe(1);
    expect(columnsFor(532)).toBe(2);
    expect(columnsFor(712)).toBe(2);
    expect(columnsFor(804)).toBe(3);
  });

  it("keeps two columns beside the 272 px sessions column and its 32 px gap from 836 px, where the task view puts the sessions beside the documents", () => {
    expect(columnsFor(835 - 272 - 32)).toBe(1);
    expect(columnsFor(836 - 272 - 32)).toBe(2);
  });

  it("never goes past three columns", () => {
    expect(columnsFor(1076)).toBe(3);
    expect(columnsFor(4000)).toBe(3);
  });
});

describe("toDocumentRows", () => {
  it("puts as many cards in a grid row as there are columns, numbering each document from one", () => {
    expect(
      shapeOf(toDocumentRows(FIVE, { view: "grid", columns: 2, pathOf })),
    ).toEqual([
      [
        ["task.md", 1],
        ["a.md", 2],
      ],
      [
        ["b.md", 3],
        ["c.md", 4],
      ],
      [["d.md", 5]],
    ]);
  });

  it("puts one document per row in the list, whatever the columns", () => {
    const rows = toDocumentRows(FIVE, { view: "list", columns: 3, pathOf });

    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.documents.length)).toEqual([1, 1, 1, 1, 1]);
  });

  it("keys each row by its layout and its first document, and has no row without documents", () => {
    expect(
      toDocumentRows(FIVE, { view: "grid", columns: 3, pathOf }).map(
        (row) => row.key,
      ),
    ).toEqual([
      "grid:.verdikt/tasks/fix-the-login/task.md",
      "grid:.verdikt/tasks/fix-the-login/c.md",
    ]);
    expect(toDocumentRows([], { view: "list", columns: 1, pathOf })).toEqual(
      [],
    );
  });

  it("keys apart two documents of the same name in different folders", () => {
    const keys = toDocumentRows(
      ofOneVersion([
        document("README.md"),
        { ...document("README.md"), path: "README.md" },
      ]),
      { view: "list", columns: 1, pathOf },
    ).map((row) => row.key);

    expect(keys).toEqual([
      "list:.verdikt/tasks/fix-the-login/README.md",
      "list:README.md",
    ]);
  });

  it("keeps one column at least", () => {
    expect(
      toDocumentRows(FIVE, { view: "grid", columns: 0, pathOf }),
    ).toHaveLength(5);
  });
});
