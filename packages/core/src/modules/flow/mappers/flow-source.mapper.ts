import type {
  FlowRepoSource,
  FlowSource,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { z } from "zod";

const baseSourceSchema = z.object({
  kind: z.literal("base"),
  ref: z.string(),
  commit: z.string(),
});

const workingTreeSourceSchema = z.object({ kind: z.literal("working-tree") });

export const repoSourceSchema: z.ZodType<FlowRepoSource> = z.discriminatedUnion(
  "kind",
  [baseSourceSchema, workingTreeSourceSchema],
);

export const flowSourceSchema: z.ZodType<FlowSource> = z.discriminatedUnion(
  "kind",
  [
    baseSourceSchema,
    workingTreeSourceSchema,
    z.object({
      kind: z.literal("worktree"),
      launched: repoSourceSchema.nullable(),
    }),
  ],
);
