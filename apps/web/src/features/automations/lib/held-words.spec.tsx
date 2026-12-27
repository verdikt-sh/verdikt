import { expect, it } from "vitest";

import { flowTrust, startTool } from "~/__tests__/tools";
import {
  type HeldAbout,
  heldWords,
  remedyOf,
} from "~/features/automations/lib/held-words";

type Question = HeldAbout["questions"][number];

const QUESTION: Question = {
  root: "/code/client-reports",
  role: "flow",
  level: "project",
  script: "scripts/collect.sh",
  reason: "changed",
  fingerprint: "one",
  content: "echo one",
  diff: null,
};

function about(changes: Partial<HeldAbout>): HeldAbout {
  return {
    hold: {
      reason: "scripts",
      scripts: [],
      commands: [],
      secrets: ["API_TOKEN"],
      servers: [],
      problem: null,
    },
    questions: [],
    tools: [],
    flowTrusts: [],
    flow: "/report",
    secretInputs: [],
    approvedBefore: false,
    ...changes,
  };
}

it.each([
  ["You have not approved this script yet.", [{ reason: "new" }], false],
  ["A script changed since you approved it.", [{}], false],
  ["2 scripts are new or changed.", [{}, { script: "b.sh" }], false],
  ["It changed again after you read it.", [{}], true],
  ["Nothing is left to approve.", [], false],
] as const)("says %s", (text, changes, approvedBefore) => {
  const questions = changes.map((change) => ({ ...QUESTION, ...change }));

  expect(heldWords(about({ questions, approvedBefore })).text).toBe(text);
});

it("counts the tools with the scripts", () => {
  const tool = startTool({ name: "collect", reason: "changed" });

  expect(heldWords(about({ tools: [tool] })).text).toBe(
    "A script changed since you approved it.",
  );
  expect(heldWords(about({ questions: [QUESTION], tools: [tool] })).text).toBe(
    "2 scripts are new or changed.",
  );
});

it("sends a missing secret to Settings, and one the automation keeps to its form", () => {
  const base = about({});
  const hold = base.hold === null ? null : { ...base.hold };
  if (hold !== null) hold.reason = "secret";

  expect(remedyOf({ ...base, hold })).toBe("settings");
  expect(remedyOf({ ...base, hold, secretInputs: ["API_TOKEN"] })).toBe("edit");
  expect(remedyOf(base)).toBeNull();
});

it("names the flows whose tools wait for a yes, with the scripts", () => {
  const flowTrusts = [flowTrust({ flow: "report" })];

  expect(heldWords(about({ flowTrusts })).text).toBe(
    "The tools of /report are not approved yet.",
  );
  expect(heldWords(about({ flowTrusts, questions: [QUESTION] })).text).toBe(
    "The tools of /report and 1 script are not approved yet.",
  );
  expect(remedyOf(about({ flowTrusts }))).toBeNull();
});
