import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { failureFingerprint, type LawFailure } from "./law-failure.mts";
import { Ledger } from "./night-ledger.mts";
import { oncePerLaw } from "./night-report.mts";
import {
  EMPTY_STATE,
  judgeNight,
  type NightState,
  stateOf,
  type Verdicts,
} from "./night-state.mts";

type Replay = "broken" | "passed" | "other";

function failureOf(
  actions: string[],
  changes: Partial<LawFailure> = {},
): LawFailure {
  return {
    oracle: "the list",
    law: "keeps-order",
    statement: "",
    authority: "",
    checkpoint: "list",
    expected: "",
    observed: "",
    start: null,
    actions,
    spec: "src/list.oracle.spec.ts",
    packageDir: "packages/core",
    replay: "replay it",
    foundBy: "exhaustive",
    ...changes,
  };
}

function judge(
  found: readonly LawFailure[],
  {
    before = EMPTY_STATE,
    replays,
  }: {
    before?: NightState;
    replays: readonly (readonly [LawFailure, readonly Replay[]])[];
  },
): Verdicts {
  const ledger = new Ledger();
  for (const failure of found) ledger.meet(failure);
  for (const [failure, ends] of replays) {
    for (const end of ends) {
      ledger.replayed(failureFingerprint(failure), { end, problem: null });
    }
  }
  return judgeNight({ ledger, before, night: "tonight" });
}

const BROKEN = ["broken", "broken", "broken"] as const;
const PASSED = ["passed", "passed", "passed"] as const;
const SHORT = failureOf(["add", "move"]);
const LONG = failureOf(["add", "add", "move"], { foundBy: "random" });

describe("judgeNight", () => {
  test("keeps one bug per law, by its shortest sequence", () => {
    const { failures } = judge([LONG, SHORT, SHORT], {
      replays: [
        [SHORT, BROKEN],
        [LONG, BROKEN],
      ],
    });

    assert.equal(failures.length, 1);
    assert.equal(failures[0]?.fingerprint, failureFingerprint(SHORT));
    assert.equal(failures[0]?.verdict, "stable");
    assert.equal(failures[0]?.novelty, "new");
    assert.equal(failures[0]?.timesMet, 3);
    assert.deepEqual(failures[0]?.otherSequences, ["add > add > move"]);
  });

  test("sets apart what fails only sometimes, and what was not replayed", () => {
    const { failures } = judge([SHORT, failureOf(["x"], { law: "other" })], {
      replays: [[SHORT, ["broken", "passed", "broken"]]],
    });

    assert.deepEqual(
      failures.map(({ verdict }) => verdict),
      ["unstable", "unconfirmed"],
    );
  });

  test("never calls stable a history that did not break again", () => {
    const vanished = failureOf(["add"], {
      law: "same-history-same-observations",
    });
    const { failures } = judge([vanished], { replays: [[vanished, BROKEN]] });

    assert.equal(failures[0]?.verdict, "unstable");
  });

  test("knows a bug the second night, though another sequence met it", () => {
    const first = judge([SHORT], { replays: [[SHORT, BROKEN]] });
    const second = judge([LONG], {
      before: first.state,
      replays: [
        [SHORT, BROKEN],
        [LONG, BROKEN],
      ],
    });

    assert.equal(second.failures.length, 1);
    assert.equal(second.failures[0]?.novelty, "known");
    assert.equal(second.failures[0]?.nights, 2);
    assert.equal(second.failures[0]?.firstSeen, "tonight");
  });

  test("calls a bug gone once its replays pass, then back if it returns", () => {
    const first = judge([SHORT], { replays: [[SHORT, BROKEN]] });
    const second = judge([], {
      before: first.state,
      replays: [[SHORT, PASSED]],
    });
    const third = judge([SHORT], {
      before: second.state,
      replays: [[SHORT, BROKEN]],
    });

    assert.deepEqual(
      second.gone.map(({ fingerprint }) => fingerprint),
      [failureFingerprint(SHORT)],
    );
    assert.equal(third.failures[0]?.novelty, "back");
  });

  test("never calls gone a bug it could not replay", () => {
    const first = judge([SHORT], { replays: [[SHORT, BROKEN]] });
    const second = judge([], {
      before: first.state,
      replays: [[SHORT, ["passed", "other", "passed"]]],
    });
    const third = judge([], { before: first.state, replays: [] });

    assert.deepEqual([second.gone, third.gone], [[], []]);
    assert.equal(second.notRechecked.length, 1);
    assert.equal(third.notRechecked.length, 1);
  });

  test("reads back the state it wrote, and refuses a damaged one", () => {
    const { state } = judge([SHORT], { replays: [[SHORT, BROKEN]] });

    assert.deepEqual(stateOf(JSON.parse(JSON.stringify(state))), state);
    assert.throws(
      () => stateOf({ version: 1, failures: { abc: {} }, gaps: {} }),
      /holds a bad abc/u,
    );
  });

  test("remembers which night judged each part of the code, and reads a state written before that", () => {
    const ledger = new Ledger();
    ledger.judgedChunks.add("one");
    const before = { ...EMPTY_STATE, judged: { one: "before", two: "before" } };
    const { state } = judgeNight({ ledger, before, night: "tonight" });
    const { judged: _, ...older } = EMPTY_STATE;

    assert.deepEqual(state.judged, { one: "tonight", two: "before" });
    assert.deepEqual(stateOf({ ...older }), EMPTY_STATE);
  });

  test("closes a gap whose change is noticed now, though its file is not judged to the end", () => {
    const ledger = new Ledger();
    ledger.killed.add("closed");
    const known = { owns: "a.ts", firstSeen: "before" };
    const before = { ...EMPTY_STATE, gaps: { closed: known, open: known } };
    const { state, closedGaps } = judgeNight({
      ledger,
      before,
      night: "tonight",
    });

    assert.equal(closedGaps, 1);
    assert.deepEqual(Object.keys(state.gaps), ["open"]);
  });

  test("tells two bugs of one law apart when neither sequence holds the other", () => {
    const other = failureOf(["drop"]);
    const { failures } = judge([SHORT, other], {
      replays: [
        [SHORT, BROKEN],
        [other, BROKEN],
      ],
    });

    assert.deepEqual(
      failures.map(({ failure }) => failure.actions),
      [["drop"], ["add", "move"]],
    );
  });

  test("reports one bug per law, with its other sequences, known ones first", () => {
    const other = failureOf(["drop"]);
    const first = judge([SHORT], { replays: [[SHORT, BROKEN]] });
    const second = judge([SHORT, other], {
      before: first.state,
      replays: [
        [SHORT, BROKEN],
        [other, BROKEN],
      ],
    });
    const [bug, ...others] = oncePerLaw(second.failures);

    assert.deepEqual(others, []);
    assert.equal(bug?.novelty, "known");
    assert.deepEqual(
      bug.alike.map(({ novelty, sequence }) => [novelty, sequence]),
      [["new", "drop"]],
    );
    assert.equal(Object.keys(second.state.failures).length, 2);
  });
});
