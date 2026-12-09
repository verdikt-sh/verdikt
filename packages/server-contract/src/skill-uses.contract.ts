import { z } from "zod";

import { serverProcedure } from "./access.js";
import { skillUsesErrors } from "./errors.js";
import {
  SKILL_USES_LARGEST_BATCH,
  sharedSkillUseSchema,
} from "./shared-skill-use.js";

const skillUsesInputSchema = z.object({
  uses: z.array(sharedSkillUseSchema).max(SKILL_USES_LARGEST_BATCH),
});

const skillUsesStoredSchema = z.object({ stored: z.number().int().min(0) });

export const skillUsesContract = {
  append: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/skill-uses" })
    .errors(skillUsesErrors)
    .input(skillUsesInputSchema)
    .output(skillUsesStoredSchema),
};

export type SkillUsesInput = z.infer<typeof skillUsesInputSchema>;

export type SkillUsesStored = z.infer<typeof skillUsesStoredSchema>;
