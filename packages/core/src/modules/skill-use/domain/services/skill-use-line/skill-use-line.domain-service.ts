import { Injectable } from "@nestjs/common";
import type { SkillUse } from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { z } from "zod";

const LINE_VERSION = 1;

const level = z.enum(["organisation", "project", "personal"]);

const optionalText = z.string().nullable();

const lineSchema = z.object({
  v: z.literal(LINE_VERSION),
  id: z.string().min(1),
  at: z.iso.datetime(),
  member: z.string().min(1),
  org: z.string().min(1),
  skill: z.string().min(1),
  level,
  caller: z.enum(["person", "flow", "agent"]),
  flow: optionalText,
  flowLevel: level.nullable(),
  flowRun: optionalText,
  flowStep: z.number().int().nonnegative().nullable(),
  repo: optionalText,
  task: z.string().min(1),
  session: z.string().min(1),
  conversation: optionalText,
  model: optionalText,
  effort: optionalText,
});

@Injectable()
export class SkillUseLineDomainService {
  public lineOf({ at, ...use }: SkillUse): string {
    return JSON.stringify({
      v: LINE_VERSION,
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
      repo: use.repo,
      task: use.task,
      session: use.session,
      conversation: use.conversation,
      model: use.model,
      effort: use.effort,
    });
  }

  public useOf(text: string): SkillUse | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    const read = lineSchema.safeParse(parsed);
    if (!read.success) {
      return null;
    }
    const { v: _version, at, ...use } = read.data;
    return { ...use, at: new Date(at) };
  }
}
