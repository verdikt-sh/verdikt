import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { isAccepted, KnownFailures, readAccepted } from "./known-failures.mts";
import { failureFingerprint, type LawFailure } from "./law-failure.mts";
import { Ledger } from "./night-ledger.mts";

const folder = realpathSync(mkdtempSync(join(tmpdir(), "known-spec-")));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

const ACCEPTED = {
  spec: "packages/core/src/list.oracle.spec.ts",
  oracle: "the list",
  law: "keeps-order",
  start: "empty",
  actions: ["add", "move"],
  reason: "the order is left to the server",
  source: "ADR-0264",
};

const FAILURE: LawFailure = {
  oracle: "the list",
  law: "ends-once",
  statement: "",
  authority: "",
  checkpoint: "",
  expected: "",
  observed: "",
  start: "empty",
  actions: ["add"],
  spec: "src/list.oracle.spec.ts",
  packageDir: "packages/core",
  replay: "replay it",
  foundBy: "exhaustive, pruned",
};

function read(entry: object): unknown {
  writeFileSync(join(folder, "accepted.json"), JSON.stringify([entry]));
  return readAccepted(folder, ["accepted.json"]);
}

describe("readAccepted", () => {
  test("reads an accepted failure with its reason and its source", () => {
    assert.deepEqual(read(ACCEPTED), [ACCEPTED]);
  });

  test("refuses one without a reason, an ADR or an issue", () => {
    assert.throws(() => read({ ...ACCEPTED, reason: " " }), /has no reason/u);
    assert.throws(
      () => read({ ...ACCEPTED, source: "we said so" }),
      /names no ADR and no issue/u,
    );
  });
});

describe("KnownFailures", () => {
  test("gives a run what earlier nights, this night and the accepted file hold", () => {
    const ledger = new Ledger();
    ledger.meet({ ...FAILURE, law: "found-tonight" });
    const known = new KnownFailures(ledger, {
      before: [FAILURE],
      accepted: [ACCEPTED],
    });

    assert.deepEqual(
      known.sequences().map(({ law }) => law),
      ["ends-once", "found-tonight", "keeps-order"],
    );
    assert.deepEqual(known.lawsOf(ACCEPTED.spec), [
      "ends-once",
      "found-tonight",
      "keeps-order",
    ]);
  });

  test("forgets a bug its replays no longer break", () => {
    const ledger = new Ledger();
    const known = new KnownFailures(ledger, {
      before: [FAILURE],
      accepted: [],
    });
    for (let replay = 0; replay < 3; replay += 1) {
      ledger.replayed(failureFingerprint(FAILURE), {
        end: "passed",
        problem: null,
      });
    }

    assert.deepEqual(known.sequences(), []);
  });

  test("accepts one sequence of a law, not the law", () => {
    const same = { ...FAILURE, law: "keeps-order", actions: ["add", "move"] };

    assert.equal(isAccepted(same, [ACCEPTED]), true);
    assert.equal(isAccepted({ ...same, actions: ["move"] }, [ACCEPTED]), false);
  });
});
