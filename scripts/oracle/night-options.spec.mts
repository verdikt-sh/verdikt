import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { durationOf, nextTimeOf, parseNightOptions } from "./night-options.mts";

const NOW = new Date(2026, 0, 10, 1, 0, 0);
const SURROUNDINGS = { now: NOW, repo: import.meta.dirname };

describe("night options", () => {
  test("adds up the parts of a duration and refuses anything else", () => {
    assert.equal(durationOf("1h30m"), 5_400_000);
    assert.equal(durationOf("45s"), 45_000);
    assert.throws(() => durationOf("soon"), /--for takes a duration/u);
  });

  test("takes the next time the clock shows the end", () => {
    assert.equal(
      nextTimeOf("07:00", NOW),
      new Date(2026, 0, 10, 7, 0).getTime(),
    );
    assert.equal(
      nextTimeOf("00:30", NOW),
      new Date(2026, 0, 11, 0, 30).getTime(),
    );
    assert.throws(() => nextTimeOf("25:00", NOW), /--until takes a time/u);
  });

  test("allows 20 GB by default and shares it between the heaps", () => {
    const options = parseNightOptions(
      ["--out", "/nowhere/nights", "--for", "6h", "--workers", "10"],
      SURROUNDINGS,
    );

    assert.equal(options.memoryBytes, 20 * 1024 ** 3);
    assert.equal(options.heapMegabytes, 2048);
    assert.equal(options.endsAt, NOW.getTime() + 21_600_000);
  });

  test("refuses to write inside the repo", () => {
    assert.throws(
      () =>
        parseNightOptions(
          ["--out", `${import.meta.dirname}/nights`, "--for", "6h"],
          SURROUNDINGS,
        ),
      /outside the repo/u,
    );
  });

  test("wants one end, not two", () => {
    assert.throws(
      () =>
        parseNightOptions(
          ["--out", "/nowhere", "--for", "6h", "--until", "07:00"],
          SURROUNDINGS,
        ),
      /Usage/u,
    );
  });
});
