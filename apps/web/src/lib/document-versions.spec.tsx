import type { Document, TaskRun } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { runOfVariants } from "~/__tests__/versioned-documents";
import {
  type VersionedDocument,
  versionedDocumentsOf,
  isDeletable,
  shownTitleOf,
  versionNoteOf,
} from "~/lib/document-versions";

const FOLDER = ".verdikt/tasks/ab-three";

const DIR = ".verdikt/runs";

const RANKS = ["careful", "terse", "broken"];

const SETTLED = { careful: "not-kept", terse: "kept" } as const;

interface Written extends Partial<Document> {
  path: string;
}

interface InVariant extends Partial<Document> {
  file?: string;
}

type Kept = "kept" | "not-kept" | null;

function written({ path, ...rest }: Written): Document {
  return {
    name: path.startsWith(FOLDER)
      ? path.slice(FOLDER.length + 1)
      : path.slice(path.lastIndexOf("/") + 1),
    path,
    kind: "markdown",
    title: path,
    excerpt: "",
    modifiedAt: "2026-07-01T10:00:00.000Z",
    initialPrompt: false,
    fingerprint: path,
    ...rest,
  };
}

function top(name: string, rest: Partial<Document> = {}): Document {
  return written({ path: `${FOLDER}/${name}`, ...rest });
}

function inVariant(
  place: string,
  { file = "summary.md", ...rest }: InVariant = {},
): Document {
  return written({ path: `${DIR}/${place}/${file}`, ...rest });
}

function run(place: string, variants: Record<string, Kept>): TaskRun {
  const [key = "", folder = "try"] = place.split("/");
  return runOfVariants({
    key,
    folder,
    variants: Object.entries(variants).map(([label, kept]) => ({
      label,
      kept,
      rank: RANKS.indexOf(label) + 1,
    })),
  });
}

function rowsOf({
  documents = [],
  variantDocuments = [],
  runs = [],
  comments = {},
}: {
  documents?: Document[];
  variantDocuments?: Document[];
  runs?: TaskRun[];
  comments?: Record<string, number>;
}): VersionedDocument[] {
  return versionedDocumentsOf({
    documents,
    variantDocuments,
    runs,
    openComments: new Map(Object.entries(comments)),
  });
}

function told({ versions }: VersionedDocument): string[] {
  return versions.map((version) =>
    [version.label, versionNoteOf(version)]
      .filter((part) => part !== null)
      .join(" | "),
  );
}

function only(rows: readonly VersionedDocument[]): VersionedDocument {
  const [row] = rows;
  if (row === undefined || rows.length > 1) {
    throw new Error(`expected one row, got ${String(rows.length)}`);
  }
  return row;
}

function named(
  rows: readonly VersionedDocument[],
  name: string,
): VersionedDocument {
  return only(rows.filter((row) => row.name === name));
}

it("names the version a run left after its run alone, under the version of the worktree", () => {
  const row = only(
    rowsOf({ documents: [top("plan.md"), top("variants/_run@r1/plan.md")] }),
  );

  expect(told(row)).toEqual(["Current | in the worktree", "Run 1"]);
  expect(row.front.path).toBe(`${FOLDER}/plan.md`);
});

it("names the version a run left before its restart apart from the one it left since", () => {
  const row = only(
    rowsOf({
      documents: [
        top("plan.md"),
        top("variants/_run@r2/plan.md"),
        top("variants/_run@r2-1/plan.md"),
      ],
    }),
  );

  expect(told(row)).toContain("Run 2");
  expect(told(row)).toContain("Run 2 · before restart 1");
});

it("names the version a run left after the variant it had kept", () => {
  const left = "variants/_run@r1/summary.md";
  const row = only(
    rowsOf({
      documents: [
        top("summary.md", { fingerprint: "careful" }),
        top(left, { fingerprint: "terse" }),
      ],
      variantDocuments: [
        inVariant("r1/try/careful", { fingerprint: "careful" }),
        inVariant("r1/try/terse", { fingerprint: "terse" }),
        inVariant("r2/try/careful", { fingerprint: "careful" }),
        inVariant("r2/try/terse", { fingerprint: "terse" }),
      ],
      runs: [
        run("r1", { careful: "not-kept", terse: "kept" }),
        run("r2", { careful: "kept", terse: "not-kept" }),
      ],
      comments: { [`${FOLDER}/${left}`]: 1 },
    }),
  );

  expect(told(row)).toContain("Run 1 · terse | kept · 1 comment");
  expect(told(row)).not.toContain("Run 1 | 1 comment");
});

it("titles a document a run left, without a title of its own, by its name and never by its folder", () => {
  const name = "variants/_run@r1/report.md";
  const untitled = only(rowsOf({ documents: [top(name, { title: name })] }));
  const titled = only(
    rowsOf({ documents: [top(name, { title: "The report" })] }),
  );

  expect(shownTitleOf(untitled)).toBe("report.md");
  expect(shownTitleOf(titled)).toBe("The report");
});

describe("before the choice", () => {
  const variantDocuments = [
    inVariant("r1/try/terse"),
    inVariant("r1/try/careful"),
  ];
  const runs = [run("r1", { careful: null, terse: null, broken: null })];

  it("gives one row, with a version per variant that wrote it, and opens the first", () => {
    const row = only(rowsOf({ variantDocuments, runs }));

    expect(row.name).toBe("summary.md");
    expect(row.front.path).toBe(`${DIR}/r1/try/careful/summary.md`);
    expect(told(row)).toEqual(["Run 1 · careful", "Run 1 · terse"]);
    expect(row.versions.map(({ colour }) => colour)).toEqual([
      "bg-variant-1",
      "bg-variant-2",
    ]);
  });

  it("counts both variants when they wrote the same content", () => {
    const row = only(
      rowsOf({
        variantDocuments: variantDocuments.map((document) => ({
          ...document,
          fingerprint: "same",
        })),
        runs,
      }),
    );

    expect(told(row)).toEqual(["Run 1 · careful, terse"]);
    expect(row.front.colour).toBeNull();
  });

  it("lets no version of a waiting choice be deleted", () => {
    const row = only(rowsOf({ variantDocuments, runs }));

    expect(row.versions.map(isDeletable)).toEqual([false, false]);
  });

  it("lists nothing of a variant whose run is not read yet", () => {
    expect(rowsOf({ variantDocuments })).toEqual([]);
  });
});

describe("after the choice", () => {
  const documents = [
    top("summary.md", { fingerprint: "terse" }),
    top("variants/careful/summary.md", { fingerprint: "careful" }),
  ];
  const variantDocuments = [
    inVariant("r1/try/careful", { fingerprint: "careful" }),
    inVariant("r1/try/terse", { fingerprint: "terse" }),
  ];
  const runs = [run("r1", SETTLED)];

  it("says where the version in the worktree comes from, then the others", () => {
    const row = only(rowsOf({ documents, variantDocuments, runs }));

    expect(row.front.path).toBe(`${FOLDER}/summary.md`);
    expect(row.front.colour).toBe("bg-variant-2");
    expect(told(row)).toEqual([
      "Run 1 · terse | in the worktree · kept",
      "Run 1 · careful | not kept",
    ]);
  });

  it("keeps the origin of the version in the worktree once it is edited", () => {
    const row = only(
      rowsOf({
        documents: [top("summary.md", { fingerprint: "edited" })],
        variantDocuments,
        runs,
      }),
    );

    expect(told(row)[0]).toBe("Run 1 · terse | in the worktree · kept");
  });

  it("never deletes what the variant wrote with the version edited since", () => {
    const row = only(
      rowsOf({
        documents: [
          top("summary.md", { fingerprint: "edited" }),
          top("variants/careful/summary.md", { fingerprint: "edited too" }),
        ],
        variantDocuments,
        runs,
      }),
    );

    expect(row.versions.map(({ files }) => files)).toEqual([
      [`${FOLDER}/summary.md`],
      [`${FOLDER}/variants/careful/summary.md`],
    ]);
  });

  it("offers no version of a variant whose copy the keep did not file", () => {
    const row = only(
      rowsOf({
        documents: [top("summary.md", { fingerprint: "terse" })],
        variantDocuments,
        runs,
      }),
    );

    expect(told(row)).toEqual(["Run 1 · terse | in the worktree · kept"]);
  });

  it("keeps the row of a version with an open comment once the others are deleted", () => {
    const row = only(
      rowsOf({
        variantDocuments,
        runs,
        comments: { [`${DIR}/r1/try/terse/summary.md`]: 1 },
      }),
    );

    expect(told(row)).toEqual(["Run 1 · terse | kept · 1 comment"]);
  });

  it("puts the numbered copy of a step played twice on the row of its document", () => {
    const row = only(
      rowsOf({
        documents: [
          ...documents,
          top("variants/careful/summary-2.md", { fingerprint: "again" }),
        ],
        variantDocuments: [
          ...variantDocuments,
          inVariant("r1/try.2/careful", { fingerprint: "again" }),
        ],
        runs: [run("r1", SETTLED), run("r1/try.2", SETTLED)],
      }),
    );

    expect(row.name).toBe("summary.md");
    expect(told(row)).toEqual([
      "Run 1 · terse | in the worktree · kept",
      "Run 1 · careful | not kept",
      "Run 1 · careful | not kept",
    ]);
  });

  it("holds the filed copy of a variant and the file it wrote as one version", () => {
    const row = only(rowsOf({ documents, variantDocuments, runs }));

    expect(row.versions.map(({ files }) => files)).toEqual([
      [`${FOLDER}/summary.md`, `${DIR}/r1/try/terse/summary.md`],
      [
        `${FOLDER}/variants/careful/summary.md`,
        `${DIR}/r1/try/careful/summary.md`,
      ],
    ]);
    expect(row.versions.map(isDeletable)).toEqual([true, true]);
  });

  it("shows the file a variant wrote apart when only it has an open comment", () => {
    const row = only(
      rowsOf({
        documents,
        variantDocuments,
        runs,
        comments: { [`${DIR}/r1/try/terse/summary.md`]: 1 },
      }),
    );

    expect(told(row)).toEqual([
      "Run 1 · terse | in the worktree · kept",
      "Run 1 · terse | kept · 1 comment",
      "Run 1 · careful | not kept",
    ]);
  });

  it("lists the document only one variant wrote, with that variant alone", () => {
    const rows = rowsOf({
      documents: [...documents, top("variants/careful/notes.md")],
      variantDocuments,
      runs,
    });

    expect(told(named(rows, "notes.md"))).toEqual([
      "Run 1 · careful | not kept",
    ]);
  });

  it("lists no document left only in the variant folders of a choice made", () => {
    expect(rowsOf({ variantDocuments, runs })).toEqual([]);
  });

  it("lists the variants of a run ended without a choice, which can then go", () => {
    const row = only(
      rowsOf({
        variantDocuments,
        runs: [
          { ...run("r1", { careful: null, terse: null }), status: "canceled" },
        ],
      }),
    );

    expect(told(row)).toEqual(["Run 1 · careful", "Run 1 · terse"]);
    expect(row.versions.map(isDeletable)).toEqual([true, true]);
  });
});

describe("over several runs", () => {
  const runs = [
    run("r1", { careful: "kept", terse: "not-kept" }),
    run("r2", { careful: "not-kept", terse: "kept" }),
  ];
  const places = [
    "r1/try/careful",
    "r1/try/terse",
    "r2/try/careful",
    "r2/try/terse",
  ];

  function filed(prints: readonly (string | null)[]) {
    const [first = null, second = null, third = null, fourth = null] = prints;
    return {
      documents: [
        top("summary.md", { fingerprint: fourth }),
        top("variants/careful/summary.md", { fingerprint: first }),
        top("variants/terse/summary.md", { fingerprint: second }),
        top("variants/careful@r2/summary.md", { fingerprint: third }),
      ],
      variantDocuments: places.map((place, index) =>
        inVariant(place, { fingerprint: prints[index] ?? null }),
      ),
      runs,
    };
  }

  it("lists each version by run, the one in the worktree first", () => {
    expect(told(only(rowsOf(filed(["a", "b", "c", "d"]))))).toEqual([
      "Run 2 · terse | in the worktree · kept",
      "Run 2 · careful | not kept",
      "Run 1 · careful | kept",
      "Run 1 · terse | not kept",
    ]);
  });

  it("tells the versions with the same content as one", () => {
    expect(told(only(rowsOf(filed(["a", "b", "a", "b"]))))).toEqual([
      "Runs 1 and 2 · terse | in the worktree · kept",
      "Runs 1 and 2 · careful | kept",
    ]);

    const same = only(rowsOf(filed(["a", "a", "a", "a"])));
    expect(told(same)).toEqual(["Runs 1 and 2 | in the worktree · kept"]);
    expect(same.front.files).toHaveLength(8);
  });

  it.each([
    [["r1", "r2", "r3"], "Runs 1 to 3 · terse"],
    [["r1", "r3"], "Runs 1 and 3 · terse"],
    [["r1", "r3", "r4"], "Runs 1, 3 and 4 · terse"],
  ])("tells the runs %j as %s", (keys, label) => {
    const row = only(
      rowsOf({
        documents: [top("summary.md", { fingerprint: "a" })],
        variantDocuments: keys.map((key) =>
          inVariant(`${key}/try/terse`, { fingerprint: "a" }),
        ),
        runs: keys.map((key) => run(key, { terse: "kept" })),
      }),
    );

    expect(row.front.label).toBe(label);
  });

  it("keeps a version with an open comment apart, whatever its content", () => {
    const row = only(
      rowsOf({
        ...filed(["a", "a", "a", "a"]),
        comments: { [`${FOLDER}/variants/terse/summary.md`]: 2 },
      }),
    );

    expect(told(row)).toEqual([
      "Runs 1 and 2 | in the worktree · kept",
      "Run 1 · terse | not kept · 2 comments",
    ]);
  });

  it("never tells a file without a fingerprint as one with another", () => {
    const row = only(rowsOf(filed([null, null, null, null])));

    expect(row.versions).toHaveLength(4);
  });

  it("shows the version in the worktree while a later run waits for its choice", () => {
    const row = only(
      rowsOf({
        documents: [top("summary.md", { fingerprint: "a" })],
        variantDocuments: [
          inVariant("r1/try/careful", { fingerprint: "a" }),
          inVariant("r2/try/careful", { fingerprint: "b" }),
          inVariant("r2/try/terse", { fingerprint: "c" }),
        ],
        runs: [
          run("r1", { careful: "kept" }),
          run("r2", { careful: null, terse: null }),
        ],
      }),
    );

    expect(told(row)).toEqual([
      "Run 1 · careful | in the worktree · kept",
      "Run 2 · careful",
      "Run 2 · terse",
    ]);
  });

  it("reads a numbered copy by the run whose content it holds, on a row of its own", () => {
    const rows = rowsOf({
      documents: [
        top("summary.md", { fingerprint: "edited" }),
        top("summary-2.md", { fingerprint: "b" }),
      ],
      variantDocuments: [
        inVariant("r1/try/careful", { fingerprint: "a" }),
        inVariant("r2/try/careful", { fingerprint: "b" }),
      ],
      runs: [run("r1", { careful: "kept" }), run("r2", { careful: "kept" })],
    });

    expect(told(named(rows, "summary-2.md"))).toEqual([
      "Run 2 · careful | in the worktree · kept",
    ]);
    expect(told(named(rows, "summary.md"))).toEqual([
      "Run 1 · careful | in the worktree · kept",
    ]);
  });

  it("finds the run of a folder filed before its run was named", () => {
    const row = only(
      rowsOf({
        documents: [
          top("summary.md", { fingerprint: "a" }),
          top("variants/terse/summary.md", { fingerprint: "c" }),
        ],
        variantDocuments: [
          inVariant("r1/try/terse", { fingerprint: "b" }),
          inVariant("r2/try/terse", { fingerprint: "c" }),
        ],
        runs: [
          run("r1", { terse: "not-kept" }),
          run("r2", { terse: "not-kept" }),
        ],
      }),
    );

    expect(told(row)).toEqual([
      "Current | in the worktree",
      "Run 2 · terse | not kept",
    ]);
  });
});

describe("a document no variant of this device wrote", () => {
  it("has one version, with nothing to say of its origin", () => {
    const row = only(
      rowsOf({ documents: [top("task.md", { initialPrompt: true })] }),
    );

    expect(row.front.origins).toEqual([]);
    expect(isDeletable(row.front)).toBe(false);
  });

  it("reads the variant of a filed document from its folder", () => {
    const row = only(
      rowsOf({
        documents: [
          top("summary.md", { fingerprint: null }),
          top("variants/careful@r2/summary.md", { fingerprint: null }),
          top("variants/careful/summary.md", { fingerprint: null }),
        ],
      }),
    );

    expect(told(row)).toEqual([
      "Current | in the worktree",
      "Run 2 · careful",
      "Run 1 · careful",
    ]);
    expect(row.versions.map(({ colour }) => colour)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("orders the rows by the time their front version was written, then by name", () => {
    const rows = rowsOf({
      documents: [
        top("b.md", { modifiedAt: "2026-07-01T10:00:00.000Z" }),
        top("a.md", { modifiedAt: "2026-07-01T10:00:00.000Z" }),
        top("c.md", { modifiedAt: "2026-07-01T12:00:00.000Z" }),
      ],
    });

    expect(rows.map(({ name }) => name)).toEqual(["c.md", "a.md", "b.md"]);
  });
});
