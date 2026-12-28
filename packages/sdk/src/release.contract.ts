import { oc } from "@orpc/contract";
import { z } from "zod";

import { UPDATE_BLOCKS } from "./electron-bridge.js";

export const breakingChangesSchema = z.strictObject({
  changes: z.array(z.strictObject({ version: z.string(), text: z.string() })),
  isComplete: z.boolean(),
});

export const publishedReleaseSchema = z.strictObject({
  version: z.string(),
  url: z.url(),
  breaking: breakingChangesSchema,
});

export const newerReleaseSchema = publishedReleaseSchema.nullable();

export const updateBlockSchema = z.enum(UPDATE_BLOCKS);

export const releaseCheckSchema = z.strictObject({
  status: z.enum(["newer", "current", "unread", "unchecked"]),
  release: newerReleaseSchema,
});

export const releaseContract = {
  newer: oc.output(newerReleaseSchema),
  checkNow: oc.output(releaseCheckSchema),
};

export type BreakingChanges = z.infer<typeof breakingChangesSchema>;

export type PublishedRelease = z.infer<typeof publishedReleaseSchema>;

export type NewerRelease = z.infer<typeof newerReleaseSchema>;

export type ReleaseCheck = z.infer<typeof releaseCheckSchema>;

export type UpdateBlock = z.infer<typeof updateBlockSchema>;
