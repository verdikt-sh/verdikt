import {
  closingMessageIn,
  skillPromptOf,
  unattendedInstructionOf,
} from "@repo/core/modules/agent-provider/domain/agent/unattended-run.catalog";
import { describe, expect, it } from "vitest";

const SKILL_FILE = "/work/repo/.claude/skills/review/SKILL.md";

describe("unattendedInstructionOf", () => {
  it("puts the last line of the step in reply, and the outputs in the final message rather than in a command", () => {
    const told = unattendedInstructionOf(
      { instruction: "Say hi.", requestsFolder: null },
      "one JSON object",
    );

    expect(told).toMatch(/^Say hi\.\n\nNobody is at the terminal/u);
    expect(told).toContain("then end with one JSON object. reply holds");
    expect(told).toContain("that line ends reply");
    expect(told).toContain("leave that command out");
    expect(told).not.toContain("the command waits for the answer");
  });

  it("says a question of the command is answered once the run can write its requests", () => {
    const told = unattendedInstructionOf(
      { instruction: "Say hi.", requestsFolder: "/requests" },
      "one JSON object",
    );

    expect(told).toContain("the command waits for the answer");
  });
});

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

describe("closingMessageIn", () => {
  it("reads the reply and the outputs", () => {
    const message = {
      reply: "Done.",
      outputs: { plan: "ship it", risk: null },
    };

    expect(closingMessageIn(JSON.stringify(message), "Codex")).toEqual({
      message,
      problem: null,
    });
  });

  it.each([
    [null, "Codex wrote no closing message"],
    ["Done.", "the closing message is not JSON"],
    ['{"reply":1}', "the closing message does not follow its schema"],
  ])("says what is wrong with %s", (text, problem) => {
    expect(closingMessageIn(text, "Codex")).toEqual({ message: null, problem });
  });
});
