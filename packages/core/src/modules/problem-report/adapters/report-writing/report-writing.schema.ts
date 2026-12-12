import { z } from "zod";

const textSchema = z
  .string()
  .max(8000)
  .nullable()
  .transform((text) => text ?? "");

export const writtenSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]+$/u),
  type: z.enum(["Bug", "Feature"]),
  steps: textSchema,
  expected: textSchema,
  lead: textSchema,
  queries: z.array(z.string().max(200)).length(3),
});

export const duplicatesSchema = z.object({
  duplicates: z.array(z.number().int()),
});

export type WrittenAnswer = z.output<typeof writtenSchema>;
