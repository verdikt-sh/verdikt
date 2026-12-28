import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

const count = z.number().int().nonnegative();

const countsSchema = z.object({
  inputTokens: count,
  outputTokens: count,
  cachedReadTokens: count,
  cacheCreationTokens: count,
  modelCalls: count,
});

export type GrokCounts = z.infer<typeof countsSchema>;

export const grokUsageSchema = z.object({ turns: z.array(z.unknown()) });

export const grokTurnSchema = z
  .object({
    turnId: z.string().min(1),
    endedAt: z.iso.datetime({ offset: true }),
    modelCalls: count,
    primaryModelId: z.string().min(1).nullish(),
    modelUsage: z.record(z.string().min(1), countsSchema).default({}),
  })
  .refine(
    ({ modelCalls, modelUsage }) =>
      modelCalls === 0 || Object.keys(modelUsage).length > 0,
  );

export type GrokTurn = z.infer<typeof grokTurnSchema>;

export const grokTurnEndSchema = z.object({
  endedAt: z.iso.datetime({ offset: true }),
});

const grokCursorSchema = z.object({
  turns: count,
  lastTurnId: z.string().nullable(),
});

export type GrokCursor = z.infer<typeof grokCursorSchema>;

export const grokCursorJson = versionedJson(grokCursorSchema);
