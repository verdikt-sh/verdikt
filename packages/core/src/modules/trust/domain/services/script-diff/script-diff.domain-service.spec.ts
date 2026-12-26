import { ScriptDiffDomainService } from "@repo/core/modules/trust/domain/services/script-diff/script-diff.domain-service";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

function mostShared(
  [first, ...before]: readonly string[],
  after: readonly string[],
): number {
  if (first === undefined) return 0;
  const place = after.indexOf(first);
  const without = mostShared(before, after);
  return place === -1
    ? without
    : Math.max(without, 1 + mostShared(before, after.slice(place + 1)));
}

function numbered(prefix: string, length: number): string[] {
  return Array.from({ length }, (_, index) => `${prefix} ${String(index)}`);
}

describe("ScriptDiffDomainService", () => {
  const diffs = new ScriptDiffDomainService();

  it("numbers each line on both sides, and counts what was added and removed", () => {
    const diff = diffs.between(
      "#!/bin/sh\npnpm install\ndocker compose up -d\n",
      "#!/bin/sh\npnpm install\ndocker compose up -d db\npnpm db:migrate\n",
    );

    expect(diff).toEqual({
      added: 2,
      removed: 1,
      lines: [
        { change: "same", before: 1, after: 1, text: "#!/bin/sh" },
        { change: "same", before: 2, after: 2, text: "pnpm install" },
        {
          change: "removed",
          before: 3,
          after: null,
          text: "docker compose up -d",
        },
        {
          change: "added",
          before: null,
          after: 3,
          text: "docker compose up -d db",
        },
        { change: "added", before: null, after: 4, text: "pnpm db:migrate" },
      ],
    });
  });

  it("keeps the lines both versions share between the changes", () => {
    const diff = diffs.between("a\nb\nc\nd\n", "a\nx\nc\nd\ny\n");

    expect(
      diff.lines.map(({ change, before, after, text }) => [
        change,
        before,
        after,
        text,
      ]),
    ).toEqual([
      ["same", 1, 1, "a"],
      ["removed", 2, null, "b"],
      ["added", null, 2, "x"],
      ["same", 3, 3, "c"],
      ["same", 4, 4, "d"],
      ["added", null, 5, "y"],
    ]);
  });

  it("shows a script written from nothing as all added, and an emptied one as all removed", () => {
    expect(diffs.between("", "echo hi\n")).toEqual({
      added: 1,
      removed: 0,
      lines: [{ change: "added", before: null, after: 1, text: "echo hi" }],
    });
    expect(diffs.between("echo hi\n", "")).toEqual({
      added: 0,
      removed: 1,
      lines: [{ change: "removed", before: 1, after: null, text: "echo hi" }],
    });
  });

  it("shows a switch to CRLF line endings as every line removed then added, without the carriage return", () => {
    expect(diffs.between("a\nb\n", "a\r\nb\r\n")).toEqual({
      added: 2,
      removed: 2,
      lines: [
        { change: "removed", before: 1, after: null, text: "a" },
        { change: "removed", before: 2, after: null, text: "b" },
        { change: "added", before: null, after: 1, text: "a" },
        { change: "added", before: null, after: 2, text: "b" },
      ],
    });
  });

  it("shows a final line ending added as the last line removed then added", () => {
    expect(diffs.between("a\nb", "a\nb\n")).toEqual({
      added: 1,
      removed: 1,
      lines: [
        { change: "same", before: 1, after: 1, text: "a" },
        { change: "removed", before: 2, after: null, text: "b" },
        { change: "added", before: null, after: 2, text: "b" },
      ],
    });
  });

  it("keeps the shared start and end of two long scripts, and gives a middle too long to compare as removed then added", () => {
    const before = [
      ...numbered("head", 3),
      ...numbered("old", 2500),
      ...numbered("tail", 3),
    ];
    const after = [
      ...numbered("head", 3),
      ...numbered("new", 2500),
      ...numbered("tail", 3),
    ];

    const diff = diffs.between(before.join("\n"), after.join("\n"));

    expect(diff.added).toBe(2500);
    expect(diff.removed).toBe(2500);
    expect(diff.lines).toHaveLength(5006);
    expect(diff.lines[2]).toEqual({
      change: "same",
      before: 3,
      after: 3,
      text: "head 2",
    });
    expect(diff.lines[3]).toEqual({
      change: "removed",
      before: 4,
      after: null,
      text: "old 0",
    });
    expect(diff.lines[2503]).toEqual({
      change: "added",
      before: null,
      after: 4,
      text: "new 0",
    });
    expect(diff.lines.at(-1)).toEqual({
      change: "same",
      before: 2506,
      after: 2506,
      text: "tail 2",
    });
  });

  it("gives both versions back whole and in order, with as few changes as can be", async () => {
    const version = fc.array(fc.constantFrom("a", "b", "c", "d"), {
      maxLength: 9,
    });

    await fc.assert(
      fc.property(version, version, (before, after) => {
        const { added, removed, lines } = diffs.between(
          before.map((line) => `${line}\n`).join(""),
          after.map((line) => `${line}\n`).join(""),
        );
        const old = lines.filter((line) => line.change !== "added");
        const next = lines.filter((line) => line.change !== "removed");
        const shared = mostShared(before, after);

        expect(old.map((line) => line.text)).toEqual(before);
        expect(old.map((line) => line.before)).toEqual(
          before.map((_, index) => index + 1),
        );
        expect(next.map((line) => line.text)).toEqual(after);
        expect(next.map((line) => line.after)).toEqual(
          after.map((_, index) => index + 1),
        );
        expect({ added, removed }).toEqual({
          added: after.length - shared,
          removed: before.length - shared,
        });
      }),
      { seed: 1, numRuns: 300 },
    );
  });

  it("compares files of hundreds of thousands of lines", () => {
    const after = numbered("new", 300_000);

    const diff = diffs.between("", after.join("\n"));

    expect(diff.added).toBe(300_000);
    expect(diff.lines).toHaveLength(300_000);
  });
});
