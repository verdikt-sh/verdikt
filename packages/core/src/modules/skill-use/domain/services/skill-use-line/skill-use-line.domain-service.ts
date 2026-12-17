import { Injectable } from "@nestjs/common";
import { VersionedJsonException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SKILL_CALLERS } from "@repo/core/modules/session/domain/session/session.types";
import type {
  FlowStepStart,
  SkillUse,
  SkillUseEntry,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { SKILL_LEVELS } from "@repo/core/modules/skill/domain/skill/skill.types";
import { z } from "zod";

const level = z.enum(SKILL_LEVELS);

const optionalText = z.string().nullable();

const SKILL_USE = z.object({
  id: z.string().min(1),
  at: z.iso.datetime(),
  member: z.string().min(1),
  org: z.string().min(1),
  skill: z.string().min(1),
  level,
  caller: z.enum(SKILL_CALLERS),
  flow: optionalText,
  flowLevel: level.nullable(),
  flowRun: optionalText,
  flowStep: z.number().int().nonnegative().nullable(),
  flowSteps: z.number().int().positive().nullable().default(null),
  repo: optionalText,
  task: z.string().min(1),
  session: z.string().min(1),
  conversation: optionalText,
  model: optionalText,
  effort: optionalText,
});

const FLOW_STEP_START = z
  .object({
    kind: z.literal("flow step start"),
    id: z.string().min(1),
    at: z.iso.datetime(),
    member: z.string().min(1),
    org: z.string().min(1),
    flow: z.string().min(1),
    flowLevel: level,
    run: z.string().min(1),
    task: z.string().min(1),
    step: z.number().int().nonnegative(),
    steps: z.number().int().positive(),
    repo: optionalText,
  })
  .refine(({ step, steps }) => step < steps);

const LINE = versionedJson(SKILL_USE).nextVersion(
  z.discriminatedUnion("kind", [
    SKILL_USE.extend({ kind: z.literal("skill use") }),
    FLOW_STEP_START,
  ]),
  (use) => ({ kind: "skill use" as const, ...use }),
);

@Injectable()
export class SkillUseLineDomainService {
  public lineOf({ at, ...use }: SkillUse): string {
    return LINE.stringify({
      kind: "skill use",
      id: use.id,
      at: at.toISOString(),
      member: use.member,
      org: use.org,
      skill: use.skill,
      level: use.level,
      caller: use.caller,
      flow: use.flow,
      flowLevel: use.flowLevel,
      flowRun: use.flowRun,
      flowStep: use.flowStep,
      flowSteps: use.flowSteps,
      repo: use.repo,
      task: use.task,
      session: use.session,
      conversation: use.conversation,
      model: use.model,
      effort: use.effort,
    });
  }

  public flowStepStartLineOf({ at, ...start }: FlowStepStart): string {
    return LINE.stringify({
      kind: "flow step start",
      id: start.id,
      at: at.toISOString(),
      member: start.member,
      org: start.org,
      flow: start.flow,
      flowLevel: start.flowLevel,
      run: start.run,
      task: start.task,
      step: start.step,
      steps: start.steps,
      repo: start.repo,
    });
  }

  public entryOf(text: string): SkillUseEntry | null {
    try {
      const value = LINE.parse(text);
      if (value.kind === "flow step start") {
        const { kind, at, ...start } = value;
        return { kind, start: { ...start, at: new Date(at) } };
      }
      const { kind, at, ...use } = value;
      return { kind, use: { ...use, at: new Date(at) } };
    } catch (error) {
      if (error instanceof VersionedJsonException) {
        return null;
      }
      throw error;
    }
  }
}
