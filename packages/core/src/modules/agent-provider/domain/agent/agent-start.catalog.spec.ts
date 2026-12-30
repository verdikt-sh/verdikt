import {
  promptWithStepInstructionOf,
  skillPromptOf,
} from "@repo/core/modules/agent-provider/domain/agent/agent-start.catalog";
import { describe, expect, it } from "vitest";

const GOES_ON =
  "What this conversation was told before about how a step ends and records its outputs, a closing JSON message included, no longer applies. What follows replaces it.";

const SKILL_FILE = "/work/repo/.claude/skills/review/SKILL.md";

describe("skillPromptOf", () => {
  it.each([
    ["/work/repo/.claude/skills/review/SKILL.md", "/review"],
    ["/home/me/.claude/skills/notes/SKILL.md", "/notes"],
    ["/plugins/acme/skills/audit/SKILL.md", "/acme:audit"],
  ])(
    "names the file %s and keeps the prompt of the step as is",
    (file, call) => {
      expect(skillPromptOf({ prompt: `${call} now`, skillFile: file })).toBe(
        `Follow the skill ${call}: its instructions are in ${file}. Read that file first, then do what it says with what follows.\n\n${call} now`,
      );
    },
  );

  it("keeps the data block of the step after its call", () => {
    const prompt = "/review the login\n\n<data>\nplan: ship it\n</data>";

    expect(skillPromptOf({ prompt, skillFile: SKILL_FILE })).toBe(
      `Follow the skill /review: its instructions are in ${SKILL_FILE}. Read that file first, then do what it says with what follows.\n\n${prompt}`,
    );
  });
});

describe("promptWithStepInstructionOf", () => {
  it.each([
    {
      prompt: "Go on.",
      stepInstruction: "End.",
      given: `${GOES_ON}\n\nEnd.\n\nGo on.`,
    },
    { prompt: "Go on.", stepInstruction: null, given: "Go on." },
    { prompt: null, stepInstruction: "End.", given: null },
  ])("gives $given", ({ given, ...start }) => {
    expect(promptWithStepInstructionOf(start)).toBe(given);
  });
});
