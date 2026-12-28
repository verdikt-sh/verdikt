import { z } from "zod";

const text = z.string().nullable().catch(null);

export const answerIdSchema = z.object({ id: z.number() });

export const printAnswerSchema = z.object({
  text: z.string().trim().min(1),
  is_error: z.boolean().default(false),
});

export const conversationAboutSchema = z.object({
  workspacePaths: z.array(z.string()).min(1),
});

export const inspectAnswerSchema = z.object({
  projectTrusted: z.boolean(),
  projectInstructions: z.array(z.object({ scope: z.string() })),
});

export const inspectedSchema = z.object({
  skills: z.array(
    z.object({
      name: z.string().min(1),
      description: text,
      source: z.object({ type: z.string(), path: text }),
      userInvocable: z.boolean().catch(true),
      invocableAs: text,
    }),
  ),
});

export const initializeAnswerSchema = z.object({
  result: z.object({
    _meta: z.object({
      modelState: z.object({
        availableModels: z
          .array(
            z.object({
              modelId: z.string().min(1),
              name: z.string().min(1),
              description: text,
              _meta: z
                .object({
                  reasoningEfforts: z
                    .array(z.object({ value: z.string() }))
                    .catch([]),
                })
                .catch({ reasoningEfforts: [] }),
            }),
          )
          .min(1),
      }),
    }),
  }),
});
