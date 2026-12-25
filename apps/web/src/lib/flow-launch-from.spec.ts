import type { FlowDetail } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  comparedVersionOf,
  continuesWith,
  filesDiffer,
  launchFromOf,
  launchProblemOf,
  localNoteOf,
  offersLocal,
  localSourceOf,
  shortSourceOf,
  sourceNameOf,
  versionNameOf,
} from "~/lib/flow-launch-from";

const BASE = {
  kind: "base",
  ref: "origin/main",
  commit: "a1b2c3d4e5",
} as const;
const CHANGED = { files: 2, only: false, outdated: false, branch: "feat/ship" };

it("offers Local only for a flow at its base whose working tree differs", () => {
  expect(offersLocal({ local: CHANGED, source: BASE })).toBe(true);
  expect(offersLocal({ local: null, source: BASE })).toBe(false);
  expect(
    offersLocal({
      local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
      source: null,
    }),
  ).toBe(false);
});

it("runs a flow only the working tree has from there, and otherwise what was chosen", () => {
  expect(
    launchFromOf(
      { local: { files: 1, only: true, outdated: false, branch: "feat/ship" } },
      "base",
    ),
  ).toBe("local");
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
  expect(continuesWith({ token: "/ship", local: CHANGED }, "local")).toBe(
    "with /ship from your local copy",
  );
  expect(continuesWith({ token: "/ship", local: CHANGED }, "base")).toBe(
    "with /ship",
  );
  const flow: Pick<FlowDetail, "token" | "local" | "localChanges"> = {
    token: "/ship",
    local: CHANGED,
    localChanges: {
      files: [
        {
          path: ".verdikt/flows/ship.yaml",
          change: "changed",
          discarded: true,
          digest: "d1",
          diff: null,
        },
        {
          path: "scripts/judge.sh",
          change: "new",
          discarded: true,
          digest: "d1",
          diff: null,
        },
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

it("names a source read from no base ref the working tree", () => {
  expect(shortSourceOf({ kind: "working-tree" })).toBe("working tree");
});

it("names a local copy by the branch of the checkout, or the working tree on none", () => {
  expect(localSourceOf(CHANGED)).toBe("feat/ship");
  expect(localSourceOf({ ...CHANGED, branch: null })).toBe("working tree");
});

it("names a version by its branch alone, and with its commit only where two versions are compared", () => {
  const flow = { source: BASE, level: "project" } as const;

  expect(sourceNameOf(BASE)).toBe("origin/main");
  expect(sourceNameOf({ kind: "working-tree" })).toBe("working tree");
  expect(versionNameOf(flow)).toBe("origin/main");
  expect(comparedVersionOf(flow)).toBe("origin/main · a1b2c3d");
});
