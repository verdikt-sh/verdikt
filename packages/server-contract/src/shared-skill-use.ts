import { z } from "zod";

export const SKILL_USES_LARGEST_BATCH = 500;

const wordSchema = z.string().min(1).max(64);

export const sharedSkillUseSchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  skill: z.string().min(1).max(256),
  level: wordSchema,
  caller: wordSchema,
  flow: z.string().max(256).nullable(),
  flowLevel: wordSchema.nullable(),
  flowRun: z.string().max(64).nullable(),
  flowStep: z.number().int().min(0).nullable(),
  flowSteps: z.number().int().min(1).nullable().optional(),
  repo: z.string().max(256).nullable(),
  task: z.string().max(64),
  session: z.string().max(64),
  conversation: z.string().max(200).nullable(),
  model: z.string().max(128).nullable(),
  effort: z.string().max(32).nullable(),
});

export type SharedSkillUse = z.infer<typeof sharedSkillUseSchema>;

const PERSONAL_SKILL_LEVEL = "personal";

export function isPersonalSkillUse({
  level,
  flowLevel,
}: Pick<SharedSkillUse, "level" | "flowLevel">): boolean {
  return level === PERSONAL_SKILL_LEVEL || flowLevel === PERSONAL_SKILL_LEVEL;
}
