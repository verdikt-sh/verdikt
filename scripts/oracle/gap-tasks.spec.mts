import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { gapOf, suitesFor } from "./gap-tasks.mts";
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
      [24, 23, 23],
    );
    assert.deepEqual(wide.flat().toSorted(), others.toSorted());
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
