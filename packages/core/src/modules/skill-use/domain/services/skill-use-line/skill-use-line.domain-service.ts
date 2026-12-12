import { Injectable } from "@nestjs/common";
import { VersionedJsonException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SKILL_CALLERS } from "@repo/core/modules/session/domain/session/session.types";
import type { SkillUse } from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { SKILL_LEVELS } from "@repo/core/modules/skill/domain/skill/skill.types";
import { z } from "zod";

const level = z.enum(SKILL_LEVELS);

const optionalText = z.string().nullable();

const LINE = versionedJson(
  z.object({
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
  }),
);

@Injectable()
export class SkillUseLineDomainService {
  public lineOf({ at, ...use }: SkillUse): string {
    return LINE.stringify({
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

  public useOf(text: string): SkillUse | null {
    try {
      const { at, ...use } = LINE.parse(text);
      return { ...use, at: new Date(at) };
    } catch (error) {
      if (error instanceof VersionedJsonException) {
        return null;
      }
      throw error;
    }
  }
}
