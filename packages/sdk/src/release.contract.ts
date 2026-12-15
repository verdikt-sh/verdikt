import { oc } from "@orpc/contract";
import { z } from "zod";

export const publishedReleaseSchema = z.strictObject({
  version: z.string(),
  url: z.url(),
});

export const newerReleaseSchema = publishedReleaseSchema.nullable();

export const updateBlockSchema = z.enum([
  "outside-applications",
  "notice-only",
]);

export const releaseCheckSchema = z.strictObject({
  status: z.enum(["newer", "current", "unread", "unchecked"]),
  release: newerReleaseSchema,
});

export const releaseContract = {
  newer: oc.output(newerReleaseSchema),
  checkNow: oc.output(releaseCheckSchema),
};

export type PublishedRelease = z.infer<typeof publishedReleaseSchema>;

export type NewerRelease = z.infer<typeof newerReleaseSchema>;

export type ReleaseCheck = z.infer<typeof releaseCheckSchema>;

export type UpdateBlock = z.infer<typeof updateBlockSchema>;
