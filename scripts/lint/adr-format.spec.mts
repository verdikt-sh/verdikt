import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  addedLineNumbers,
  planMoves,
  renumberTitle,
  rewriteAddedLines,
} from "./adr-format.mts";

const ADR = "ADR-";
const MOVES = planMoves(["docs/adr/0140-b.md"], new Set(["0140"]), [140]);
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "adr-format.mts");

function inRepo(
  run: (root: string, git: (...args: string[]) => string) => void,
) {
  const root = mkdtempSync(join(tmpdir(), "adr-fix-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
      { cwd: root, encoding: "utf8" },
    );
  try {
    git("init", "-q", "-b", "main");
    run(root, git);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const adr = (number: string, title: string, body = "") =>
  `---\nstatus: accepted\n---\n\n# ${number} — ${title}\n${body}`;
const write = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const fix = (root: string) =>
  execFileSync(process.execPath, [SCRIPT, "--fix", "main"], {
    cwd: root,
    encoding: "utf8",
  });

describe("planMoves", () => {
  test("moves an added ADR whose number the base claims to the next free one", () => {
    assert.deepEqual(
      planMoves(["docs/adr/0140-b.md"], new Set(["0139", "0140"]), [139, 140]),
      [
        {
          path: "docs/adr/0140-b.md",
          number: "0140",
          to: "docs/adr/0141-b.md",
          toNumber: "0141",
        },
      ],
    );
  });

  test("keeps an added ADR whose number is free", () => {
    assert.deepEqual(
      planMoves(["docs/adr/0140-b.md"], new Set(["0139"]), [139, 140]),
      [],
    );
  });

  test("counts from the highest number on either side, one after the other", () => {
    assert.deepEqual(
      planMoves(
        ["docs/adr/0140-b.md", "docs/adr/0141-c.md"],
        new Set(["0140", "0141", "0142"]),
        [140, 141, 142],
      ).map((move) => move.to),
      ["docs/adr/0143-b.md", "docs/adr/0144-c.md"],
    );
  });

  test("moves the second of two added ADRs that share a free number", () => {
    assert.deepEqual(
      planMoves(
        ["docs/adr/0140-b.md", "docs/adr/0140-c.md"],
        new Set(["0139"]),
        [139, 140],
      ).map((move) => move.to),
      ["docs/adr/0141-c.md"],
    );
  });
});

describe("addedLineNumbers", () => {
  test("reads the new-side lines of each zero-context hunk", () => {
    const diff = [
      "diff --git a/x.md b/x.md",
      "@@ -1,0 +2,2 @@",
      "+one",
      "+two",
      "@@ -5 +7 @@",
      "-old",
      "+new",
      "@@ -9,3 +10,0 @@",
    ].join("\n");
    assert.deepEqual([...addedLineNumbers(diff)], [2, 3, 7]);
  });
});

describe("rewriteAddedLines", () => {
  test("rewrites references and links on added lines only", () => {
    const text = [
      `Kept from the base: ${ADR}0140, 0140-b.md.`,
      `Added: ${ADR}0140, see [it](docs/adr/0140-b.md), and ${ADR}0139.`,
    ].join("\n");
    assert.equal(
      rewriteAddedLines(text, new Set([2]), MOVES),
      [
        `Kept from the base: ${ADR}0140, 0140-b.md.`,
        `Added: ${ADR}0141, see [it](docs/adr/0141-b.md), and ${ADR}0139.`,
      ].join("\n"),
    );
  });
});

describe("renumberTitle", () => {
  test("renumbers the heading and nothing else", () => {
    const [move] = MOVES;
    assert.ok(move);
    const text = "---\nstatus: accepted\n---\n\n# 0140 — B\n\nAfter 0140.\n";
    assert.equal(
      renumberTitle(text, move),
      "---\nstatus: accepted\n---\n\n# 0141 — B\n\nAfter 0140.\n",
    );
  });
});

describe("--fix", () => {
  test("renumbers the branch's ADR and its added references, not the base's", () => {
    inRepo((root, git) => {
      write(root, "docs/adr/0139-old.md", adr("0139", "Old"));
      write(root, "notes.md", `Base cites ${ADR}0139.\n`);
      git("add", ".");
      git("commit", "-q", "-m", "base");
      git("checkout", "-q", "-b", "branch");
      write(
        root,
        "docs/adr/0140-b.md",
        adr("0140", "B", `\nAfter ${ADR}0139.\n`),
      );
      write(
        root,
        "notes.md",
        `Base cites ${ADR}0139.\nBranch cites ${ADR}0140.\n`,
      );
      git("add", ".");
      git("commit", "-q", "-m", "branch");
      git("checkout", "-q", "main");
      write(root, "docs/adr/0140-a.md", adr("0140", "A"));
      git("add", ".");
      git("commit", "-q", "-m", "main");
      git("checkout", "-q", "branch");

      assert.equal(fix(root), "docs/adr/0140-b.md -> docs/adr/0141-b.md\n");
      assert.equal(existsSync(join(root, "docs/adr/0140-b.md")), false);
      assert.equal(
        readFileSync(join(root, "docs/adr/0141-b.md"), "utf8"),
        adr("0141", "B", `\nAfter ${ADR}0139.\n`),
      );
      assert.equal(
        readFileSync(join(root, "notes.md"), "utf8"),
        `Base cites ${ADR}0139.\nBranch cites ${ADR}0141.\n`,
      );
      assert.match(
        git("status", "--short"),
        /^R. docs\/adr\/0140-b\.md -> docs\/adr\/0141-b\.md$/m,
      );
    });
  });

  test("prints nothing when no added ADR collides", () => {
    inRepo((root, git) => {
      write(root, "docs/adr/0139-old.md", adr("0139", "Old"));
      git("add", ".");
      git("commit", "-q", "-m", "base");
      git("checkout", "-q", "-b", "branch");
      write(root, "docs/adr/0140-b.md", adr("0140", "B"));
      git("add", ".");
      git("commit", "-q", "-m", "branch");

      assert.equal(fix(root), "");
      assert.equal(git("status", "--short"), "");
    });
  });
});
