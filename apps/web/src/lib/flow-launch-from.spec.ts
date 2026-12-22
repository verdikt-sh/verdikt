import type { FlowDetail } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  continueLabelOf,
  filesDiffer,
  launchFromOf,
  launchProblemOf,
  localNoteOf,
  offersLocal,
  runSourceOf,
  shortSourceOf,
} from "~/lib/flow-launch-from";

const BASE = {
  kind: "base",
  ref: "origin/main",
  commit: "a1b2c3d4e5",
} as const;
const CHANGED = { files: 2, only: false };

it("offers Local only for a flow at its base whose working tree differs", () => {
  expect(offersLocal({ local: CHANGED, source: BASE })).toBe(true);
  expect(offersLocal({ local: null, source: BASE })).toBe(false);
  expect(offersLocal({ local: { files: 1, only: true }, source: null })).toBe(
    false,
  );
});

it("runs a flow only the working tree has from there, and otherwise what was chosen", () => {
  expect(launchFromOf({ local: { files: 1, only: true } }, "base")).toBe(
    "local",
  );
  expect(launchFromOf({ local: CHANGED }, "base")).toBe("base");
  expect(launchFromOf({ local: CHANGED }, "local")).toBe("local");
});

it("tells why the version launched cannot start, the local copy's own reason when it is launched", () => {
  const flow = {
    local: CHANGED,
    problem: "The base is broken.",
    localChanges: {
      files: [],
      stepCount: 1,
      problem: null,
      problemDetail: null,
    },
  };

  expect(launchProblemOf(flow, "base")).toBe("The base is broken.");
  expect(launchProblemOf(flow, "local")).toBeNull();
});

it("names the version on the button and the files a local launch takes", () => {
  expect(continueLabelOf({ token: "/ship" }, "local")).toBe(
    "Continue with local /ship",
  );
  expect(continueLabelOf({ token: "/ship" }, "base")).toBe(
    "Continue with /ship",
  );
  const flow: Pick<FlowDetail, "token" | "local" | "localChanges"> = {
    token: "/ship",
    local: CHANGED,
    localChanges: {
      files: [
        { path: ".verdikt/flows/ship.yaml", change: "changed", diff: null },
        { path: "scripts/judge.sh", change: "new", diff: null },
      ],
      stepCount: 9,
      problem: null,
      problemDetail: null,
    },
  };
  expect(localNoteOf(flow, "local")).toBe(
    "/ship runs from your working tree, not pushed yet: .verdikt/flows/ship.yaml, scripts/judge.sh.",
  );
  expect(localNoteOf(flow, "base")).toBeNull();
});

it("shortens the base commit and counts the files that differ", () => {
  expect(shortSourceOf(BASE)).toBe("origin/main · a1b2c3d");
  expect(filesDiffer(1)).toBe("1 file differs");
  expect(filesDiffer(2)).toBe("2 files differ");
});

it("names a run's source by its base ref and commit, or local", () => {
  expect(runSourceOf(BASE)).toBe("origin/main · a1b2c3d");
  expect(runSourceOf({ kind: "working-tree" })).toBe("local");
});
