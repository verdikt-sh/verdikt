import { z } from "zod";

export const UPDATER_PORT = 3001;

export const UPDATE_PATH = "/update";

export const UPDATER_HEALTH_PATH = "/health";

export const MIN_SECRET_LENGTH = 32;

export const updateRequestSchema = z.strictObject({
  version: z.string().max(64),
});

export const updaterRefusalSchema = z.object({
  refusal: z
    .enum(["running", "not-allowed", "version-refused", "other-image"])
    .catch("not-allowed"),
});

export type UpdaterRefusal = z.infer<typeof updaterRefusalSchema>["refusal"];

const updaterRunSchema = z.object({
  version: z.string(),
  digest: z.string().nullable().default(null),
  state: z.enum(["updating", "failed", "done"]),
  startedAt: z.iso.datetime(),
  failure: z
    .enum(["image-missing", "not-ready", "stopped", "interrupted", "unknown"])
    .catch("unknown")
    .nullable(),
});

export type UpdaterRun = z.infer<typeof updaterRunSchema>;

export type UpdaterFailure = NonNullable<UpdaterRun["failure"]>;

export const updaterAnswerSchema = z.object({
  run: updaterRunSchema.nullable(),
});
