import {
  SkillCallDomainService,
  type StepPrompt,
} from "@repo/core/modules/session/domain/services/skill-call/skill-call.domain-service";
import type { SkillCallFacts } from "@repo/core/modules/session/domain/session/session.types";
import { describe, expect, it } from "vitest";

const rule = new SkillCallDomainService();

const STEP_PROMPT = "a14ae62f-be25-4519-bf91-505f279f60ca";
const LATER_PROMPT = "7486d141-b3ee-4f50-8d09-ef94310dcf6a";
const NO_STEP: StepPrompt = { pending: false, promptId: null };

function typed(
  commandName: string,
  more: Partial<SkillCallFacts> = {},
): SkillCallFacts {
  return {
    expansionType: "slash_command",
    commandName,
    commandSource: "projectSettings",
    toolSkill: null,
    ...more,
  };
}

function used(skill: string): SkillCallFacts {
  return {
    expansionType: null,
    commandName: null,
    commandSource: null,
    toolSkill: skill,
  };
}

describe("SkillCallDomainService", () => {
  describe("which skill a report calls, and who called it", () => {
    it("gives a skill the person typed to the person", () => {
      expect(
        rule.callOf({
          event: "prompt-expanded",
          promptId: LATER_PROMPT,
          skillCall: typed("zebra-note"),
          step: NO_STEP,
        }),
      ).toEqual({ skill: "zebra-note", caller: "person" });
    });

    it("keeps the name a plugin skill was called with", () => {
      expect(
        rule.callOf({
          event: "prompt-expanded",
          promptId: LATER_PROMPT,
          skillCall: typed("zp:okapi", { commandSource: "plugin" }),
          step: NO_STEP,
        }),
      ).toEqual({ skill: "zp:okapi", caller: "person" });
    });

    it("names a frozen skill by its own name", () => {
      const calling = (commandName: string) =>
        rule.callOf({
          event: "prompt-expanded",
          promptId: LATER_PROMPT,
          skillCall: typed(commandName, { commandSource: "plugin" }),
          step: NO_STEP,
        })?.skill;

      expect(calling("verdikt-flow:zebra-note")).toBe("zebra-note");
      expect(calling("verdikt-flow:acme__okapi")).toBe("acme:okapi");
      expect(calling("verdikt-flow:code--okapi")).toBe("code--okapi");
      expect(
        rule.callOf({
          event: "tool-started",
          promptId: LATER_PROMPT,
          skillCall: used("verdikt-flow:zebra-note"),
          step: NO_STEP,
        }),
      ).toEqual({ skill: "zebra-note", caller: "agent" });
    });

    it("gives the skill of a step's own prompt to the flow", () => {
      expect(
        rule.callOf({
          event: "prompt-expanded",
          promptId: STEP_PROMPT,
          skillCall: typed("review"),
          step: { pending: false, promptId: STEP_PROMPT },
        }),
      ).toEqual({ skill: "review", caller: "flow" });
    });

    it("gives the skill of a step's prompt to the flow when its submit was not heard", () => {
      expect(
        rule.callOf({
          event: "prompt-expanded",
          promptId: STEP_PROMPT,
          skillCall: typed("review"),
          step: { pending: true, promptId: null },
        }),
      ).toEqual({ skill: "review", caller: "flow" });
    });

    it("gives a skill the person types later in a step to the person", () => {
      expect(
        rule.callOf({
          event: "prompt-expanded",
          promptId: LATER_PROMPT,
          skillCall: typed("review"),
          step: { pending: false, promptId: STEP_PROMPT },
        }),
      ).toEqual({ skill: "review", caller: "person" });
    });

    it("gives a skill the person typed to the person when the report names no prompt", () => {
      expect(
        rule.callOf({
          event: "prompt-expanded",
          promptId: null,
          skillCall: typed("review"),
          step: NO_STEP,
        }),
      ).toEqual({ skill: "review", caller: "person" });
    });

    it("gives a skill the agent called through the Skill tool to the agent, even in a step", () => {
      expect(
        rule.callOf({
          event: "tool-started",
          promptId: STEP_PROMPT,
          skillCall: used("zebra-note"),
          step: { pending: true, promptId: null },
        }),
      ).toEqual({ skill: "zebra-note", caller: "agent" });
    });

    it.each([
      {
        kind: "a built-in command",
        event: "prompt-expanded",
        skillCall: typed("model", { commandSource: "builtin" }),
      },
      {
        kind: "an expansion that is not a slash command",
        event: "prompt-expanded",
        skillCall: typed("zebra-note", { expansionType: "mcp_prompt" }),
      },
      {
        kind: "an expansion with no name",
        event: "prompt-expanded",
        skillCall: typed(""),
      },
      {
        kind: "an expansion that names nothing",
        event: "prompt-expanded",
        skillCall: typed("", { commandName: null }),
      },
      {
        kind: "a Skill tool with no skill",
        event: "tool-started",
        skillCall: used(""),
      },
      {
        kind: "another tool",
        event: "tool-started",
        skillCall: typed("review", { toolSkill: null }),
      },
      {
        kind: "the Skill tool after it ran",
        event: "tool-ended",
        skillCall: used("zebra-note"),
      },
      {
        kind: "a report with no skill",
        event: "tool-started",
        skillCall: null,
      },
    ] as const)("calls no skill on $kind", ({ event, skillCall }) => {
      expect(
        rule.callOf({
          event,
          promptId: LATER_PROMPT,
          skillCall,
          step: NO_STEP,
        }),
      ).toBeNull();
    });
  });

  describe("the step's prompt", () => {
    it("is the first prompt submitted to a step's claude, and only that one", () => {
      const pending: StepPrompt = { pending: true, promptId: null };

      const sent = rule.stepPromptAfter({
        event: "prompt-submitted",
        promptId: STEP_PROMPT,
        step: pending,
      });
      const later = rule.stepPromptAfter({
        event: "prompt-submitted",
        promptId: LATER_PROMPT,
        step: sent,
      });

      expect(sent).toEqual({ pending: false, promptId: STEP_PROMPT });
      expect(later).toEqual(sent);
    });

    it("waits for a submit, whatever reports come before it", () => {
      const pending: StepPrompt = { pending: true, promptId: null };

      expect(
        rule.stepPromptAfter({
          event: "tool-started",
          promptId: null,
          step: pending,
        }),
      ).toEqual(pending);
    });

    it("is consumed by the step's skill when its submit was not heard", () => {
      expect(
        rule.stepPromptAfter({
          event: "prompt-expanded",
          promptId: STEP_PROMPT,
          step: { pending: true, promptId: null },
        }),
      ).toEqual({ pending: false, promptId: STEP_PROMPT });
    });
  });
});
