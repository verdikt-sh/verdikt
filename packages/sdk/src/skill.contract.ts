import { oc } from "@orpc/contract";
import { z } from "zod";

import { agentIdSchema } from "./preference.contract.js";
import { startAskSchema } from "./repo.contract.js";

export const listSkillsInputSchema = startAskSchema.extend({
  repoId: z.uuid(),
  agent: agentIdSchema.nullable(),
});

export const listedSkillLevelSchema = z.enum(["project", "personal"]);

export const skillSchema = z.strictObject({
  name: z.string(),
  description: z.string().nullable(),
  level: listedSkillLevelSchema,
});

export const skillFoldersSchema = z.strictObject({
  project: z.array(z.string()),
  personal: z.array(z.string()),
});

export const skillListSchema = z.strictObject({
  skills: z.array(skillSchema),
  outranked: z.array(skillSchema),
  folders: skillFoldersSchema,
});

export const skillContract = {
  list: oc.input(listSkillsInputSchema).output(skillListSchema),
};

export type ListSkillsInput = z.infer<typeof listSkillsInputSchema>;
export type ListedSkillLevel = z.infer<typeof listedSkillLevelSchema>;
export type Skill = z.infer<typeof skillSchema>;
export type SkillFolders = z.infer<typeof skillFoldersSchema>;
export type SkillList = z.infer<typeof skillListSchema>;
