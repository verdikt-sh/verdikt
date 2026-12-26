import { oc } from "@orpc/contract";
import { z } from "zod";

import { startAskSchema } from "./repo.contract.js";

export const listSkillsInputSchema = startAskSchema.extend({
  repoId: z.uuid(),
});

export const skillSchema = z.strictObject({
  name: z.string(),
  description: z.string().nullable(),
});

export const skillListSchema = z.strictObject({
  skills: z.array(skillSchema),
});

export const skillContract = {
  list: oc.input(listSkillsInputSchema).output(skillListSchema),
};

export type ListSkillsInput = z.infer<typeof listSkillsInputSchema>;
export type Skill = z.infer<typeof skillSchema>;
export type SkillList = z.infer<typeof skillListSchema>;
