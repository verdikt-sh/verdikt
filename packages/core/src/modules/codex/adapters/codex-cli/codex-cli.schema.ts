import { z } from "zod";

const text = z.string().nullable().catch(null);

export const bundledModelsSchema = z.object({
  models: z.array(
    z.object({
      slug: z.string().min(1),
      display_name: z.string().min(1),
      description: text,
      visibility: z.string().catch("hide"),
      supported_reasoning_levels: z
        .array(z.object({ effort: z.string() }))
        .catch([]),
    }),
  ),
});

export const hooksListAnswerSchema = z.object({
  id: z.number(),
  result: z.object({
    data: z.array(
      z.object({
        hooks: z.array(
          z.object({
            key: z.string().min(1),
            command: text,
            source: text,
            currentHash: z.string().min(1),
          }),
        ),
      }),
    ),
  }),
});

export const skillsAnswerSchema = z.object({
  id: z.number(),
  result: z.object({
    data: z.array(
      z.object({
        skills: z.array(
          z.object({
            name: z.string().min(1),
            description: text,
            path: z.string(),
            scope: z.string(),
            enabled: z.boolean().catch(true),
          }),
        ),
      }),
    ),
  }),
});

export const configAnswerSchema = z.object({
  id: z.number(),
  result: z.object({
    config: z.object({ developer_instructions: z.string().nullish() }),
  }),
});

export const answerIdSchema = z.object({ id: z.number() });
