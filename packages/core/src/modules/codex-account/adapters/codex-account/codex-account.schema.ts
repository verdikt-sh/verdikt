import { z } from "zod";

export const accountAnswerSchema = z.object({
  result: z.object({
    account: z
      .object({
        type: z.string(),
        email: z.string().nullish(),
        planType: z.string().nullish(),
      })
      .nullable(),
    requiresOpenaiAuth: z.boolean(),
  }),
});

export const signInAnswerSchema = z.object({
  result: z.object({ loginId: z.string(), authUrl: z.url() }),
});

export const signInEndSchema = z.object({
  method: z.literal("account/login/completed"),
  params: z.object({ loginId: z.string().nullish(), success: z.boolean() }),
});

export const answerIdSchema = z.object({ id: z.number() });
