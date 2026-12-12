import { z } from "zod";

import { ROLES, serverProcedure } from "./access.js";
import { documentSettingsSchema } from "./documents.contract.js";

export const MEMBER_NAME_LENGTH = { min: 1, max: 64 } as const;

export const memberNameSchema = z
  .string()
  .trim()
  .min(MEMBER_NAME_LENGTH.min)
  .max(MEMBER_NAME_LENGTH.max);

export const memberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(ROLES).catch("member"),
});

export const accountSchema = z.object({
  member: memberSchema,
  organization: z.object({
    id: z.string().optional(),
    name: z.string(),
    pluginRepository: z.string().optional(),
    documents: documentSettingsSchema.optional(),
  }),
  server: z.object({ url: z.string() }),
  deviceId: z.string(),
});

export const accountContract = {
  me: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/account" })
    .output(accountSchema),
  rename: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/account/name" })
    .input(z.object({ name: memberNameSchema }))
    .output(memberSchema),
};

export type Member = z.infer<typeof memberSchema>;

export type Account = z.infer<typeof accountSchema>;
