import { z } from "zod";

export const SKILL_USES_LARGEST_BATCH = 500;

const sharedLevelSchema = z.enum(["organisation", "project"]);

export const sharedSkillUseSchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  skill: z.string().min(1).max(256),
  level: sharedLevelSchema,
  caller: z.enum(["person", "flow", "agent"]),
  flow: z.string().max(256).nullable(),
  flowLevel: sharedLevelSchema.nullable(),
  flowRun: z.string().max(64).nullable(),
  flowStep: z.number().int().min(0).nullable(),
  repo: z.string().max(256).nullable(),
  task: z.string().max(64),
  session: z.string().max(64),
  conversation: z.string().max(200).nullable(),
  model: z.string().max(128).nullable(),
  effort: z.string().max(32).nullable(),
});

export type SharedSkillUse = z.infer<typeof sharedSkillUseSchema>;
