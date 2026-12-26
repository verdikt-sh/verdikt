import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  holdsInOrder,
  lawIn,
  reportedFailures,
  testResultsOf,
} from "./law-failure.mts";

function reportOf(...assertionResults: object[]): object {
  return { testResults: [{ status: "failed", assertionResults }] };
}

describe("testResultsOf", () => {
  test("tells what was skipped apart from what failed", () => {
    const results = testResultsOf({
      ...reportOf(
        {
          status: "failed",
          title: "holds its laws",
          ancestorTitles: ["exhaustive oracle: the list"],
          failureMessages: ["boom"],
        },
        { status: "pending", title: "finds the calibration one" },
        { status: "passed", title: "declares its files" },
      ),
    });

    assert.equal(results?.passed, 1);
    assert.deepEqual(results?.failed, [
      { oracle: "the list", title: "holds its laws", message: "boom" },
    ]);
    assert.deepEqual(results?.skipped, ["finds the calibration one"]);
  });

  test("counts a spec that did not load as a failure", () => {
    const results = testResultsOf({
      testResults: [
        { status: "failed", assertionResults: [], message: "no such module" },
      ],
    });

    assert.equal(results?.passed, 0);
    assert.equal(results?.failed[0]?.message, "no such module");
  });
});

describe("holdsInOrder", () => {
  test("finds actions in their order, whatever comes between", () => {
    assert.equal(holdsInOrder(["add", "undo", "move"], ["add", "move"]), true);
    assert.equal(holdsInOrder(["move", "add"], ["add", "move"]), false);
    assert.equal(holdsInOrder(["add"], []), true);
  });
});

describe("reportedFailures", () => {
  test("reads every failure of a run that goes on past the first", () => {
    const failures = reportedFailures(
      {
        oracle: "archiving: faults",
        spec: "src/archive.oracle.spec.ts",
        failures: [
          {
            law: { id: "nothing-is-lost" },
            offence: "a document is gone",
            start: "faults",
            actions: ["disk.write fails"],
            replay: "replay it",
          },
          { law: { id: "ends-once" }, start: "faults", actions: [] },
        ],
      },
      { packageDir: "packages/core", foundBy: "faults" },
    );

    assert.deepEqual(
      failures.map(({ law, observed, actions }) => [law, observed, actions]),
      [
        ["nothing-is-lost", "a document is gone", ["disk.write fails"]],
        ["ends-once", "", []],
      ],
    );
  });

  test("names the law of a replay that prints it as a value", () => {
    const message =
      "expected { law: { id: 'ends-once', statement: 's' }, offence: 'o' } to be null";

    assert.equal(lawIn(message), "ends-once");
  });
});
