import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";

import {
  type GapPlan,
  gapOf,
  GapTasks,
  planGaps,
  suitesFor,
} from "./gap-tasks.mts";
import { Ledger } from "./night-ledger.mts";
import { ownedFilesIn, suitesIn } from "./oracle-specs.mts";

const CORE = "packages/core/src/modules/flow";
const FILES = [
  `${CORE}/domain/run.aggregate.ts`,
  `${CORE}/domain/run.aggregate.spec.ts`,
  `${CORE}/domain/run.aggregate.oracle.spec.ts`,
  `${CORE}/domain/run.perf.spec.ts`,
  `${CORE}/flow.service.spec.ts`,
  `${CORE}/flow.service.oracle.spec.ts`,
  "packages/core/src/modules/task/task.service.spec.ts",
];

describe("suitesFor", () => {
  test("takes the specs beside a file and the oracle that owns it, then the rest of its module", () => {
    const spec = {
      path: `${CORE}/flow.service.oracle.spec.ts`,
      file: "",
      packageDir: "",
      owns: [`${CORE}/domain/run.aggregate.ts`],
      suites: [],
    };
    const { near, wide } = suitesFor(`${CORE}/domain/run.aggregate.ts`, {
      files: FILES,
      specs: [spec],
    });

    assert.deepEqual(near, [FILES[1], FILES[2], FILES[5]]);
    assert.deepEqual(wide, [[FILES[4]]]);
  });

  test("shares the specs of a large module between runs that each fit the time limit", () => {
    const others = Array.from(
      { length: 70 },
      (_, index) => `${CORE}/services/${String(index)}.service.spec.ts`,
    );
    const { wide } = suitesFor(`${CORE}/domain/run.aggregate.ts`, {
      files: [...FILES.slice(0, 2), ...others],
      specs: [],
    });

    assert.deepEqual(
      wide.map((part) => part.length),
      [12, 12, 12, 12, 11, 11],
    );
    assert.deepEqual(wide.flat().toSorted(), others.toSorted());
  });
});

const LARGE = `${CORE}/large.service.ts`;
const SMALL = `${CORE}/small.service.ts`;

function planOf(judged: Readonly<Record<string, string>>): GapPlan {
  const repo = mkdtempSync(join(tmpdir(), "verdikt-gaps-"));
  const texts = {
    [LARGE]: `export const all = [${"1, ".repeat(60)}];\n`,
    [SMALL]: "export const one = 1;\n",
  };
  try {
    for (const [path, text] of Object.entries(texts)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    const files = Object.keys(texts).flatMap((path) => [
      path,
      path.replace(/\.ts$/u, ".spec.ts"),
    ]);
    return planGaps([LARGE, SMALL], { repo, files, specs: [], judged });
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

describe("planGaps", () => {
  test("takes a part of each file in turn, so a large file does not take the night", () => {
    const owns = planOf({}).chunks.map((chunk) => chunk.owns);

    assert.ok(owns.length > 2);
    assert.deepEqual(owns.slice(0, 2).toSorted(), [LARGE, SMALL]);
  });

  test("starts with what no night judged, then with what was judged longest ago", () => {
    const { chunks } = planOf({});
    const [first, second, ...others] = chunks.map(({ key }) => key);
    const judged = {
      [String(first)]: "2026-01-02",
      [String(second)]: "2026-01-01",
    };

    assert.deepEqual(
      planOf(judged).chunks.map(({ key }) => key),
      [...others, second, first],
    );
  });
});

describe("GapTasks", () => {
  test("says why the specs did not pass before any mutant, and leaves the part for another night", () => {
    const ledger = new Ledger();
    const [chunk] = planOf({}).chunks;
    assert.ok(chunk !== undefined);
    const task = new GapTasks(ledger, "").near(chunk);
    const dir = mkdtempSync(join(tmpdir(), "verdikt-gaps-"));
    try {
      writeFileSync(
        join(dir, "gaps.json"),
        JSON.stringify({ owns: chunk.owns, suites: [], baseline: "too slow" }),
      );
      task?.finished({
        dir,
        ending: "exited",
        code: 1,
        milliseconds: 1,
        peakBytes: 0,
        seconds: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    assert.equal(
      ledger.broken[0]?.why,
      "its specs before any mutant: too slow",
    );
    assert.equal(ledger.judgedChunks.size, 0);
  });
});

describe("gapOf", () => {
  test("keeps its fingerprint when the line moves in the file", () => {
    const mutant = {
      line: 10,
      column: 7,
      operator: "number",
      original: "1",
      replacement: "0",
      lineText: "  a = 1;",
    };
    const moved = { ...mutant, line: 40, column: 9, lineText: "    a = 1;" };

    assert.equal(
      gapOf("a.ts", { mutant, isWide: false }).fingerprint,
      gapOf("a.ts", { mutant: moved, isWide: true }).fingerprint,
    );
  });
});

describe("oracle specs", () => {
  test("reads the suites a spec calls and the files its oracle owns", () => {
    const text = [
      'import { oracleSuite } from "@repo/core/test-utils/oracle";',
      'const ORACLE = { owns: [ "packages/a.ts", "packages/b.ts" ] };',
      "oracleSuite(ORACLE);",
      "exhaustiveSuite<A, B, C>(ORACLE, {});",
    ].join("\n");

    assert.deepEqual(suitesIn(text), ["oracleSuite", "exhaustiveSuite"]);
    assert.deepEqual(ownedFilesIn(text), ["packages/a.ts", "packages/b.ts"]);
    assert.deepEqual(suitesIn("oracleSuite(ORACLE);"), []);
  });
});
