import { z } from "zod";

export const authStatusSchema = z.object({
  loggedIn: z.boolean(),
  email: z.string().nullish(),
  subscriptionType: z.string().nullish(),
  authMethod: z.string().nullish(),
  apiKeySource: z.string().nullish(),
});

export type PrintedStatus = z.infer<typeof authStatusSchema>;
