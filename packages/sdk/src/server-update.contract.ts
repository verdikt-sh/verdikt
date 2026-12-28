import { oc } from "@orpc/contract";
import { z } from "zod";

import { newerReleaseSchema } from "./release.contract.js";

export const serverUpdateProgressSchema = z
  .strictObject({
    from: z.string(),
    to: z.string(),
    phase: z.enum(["updating", "migrating", "done", "failed", "late"]),
    failure: z
      .enum(["image-missing", "not-ready", "stopped", "interrupted", "unknown"])
      .nullable(),
  })
  .nullable();

export const offeredServerUpdateSchema = newerReleaseSchema
  .unwrap()
  .extend({
    outdatedDevices: z.number().int().nullable(),
  })
  .nullable();

export const organisationServerUpdateSchema = z.strictObject({
  orgId: z.string(),
  organisation: z.string(),
  version: z.string().nullable(),
  way: z.enum(["none", "compose", "cloud-run"]),
  offered: offeredServerUpdateSchema,
  progress: serverUpdateProgressSchema,
});

export const serverUpdatesSchema = z.strictObject({
  updates: z.array(organisationServerUpdateSchema),
});

export const serverUpdateDoneSchema = z.null();

export const startServerUpdateInputSchema = z.strictObject({
  orgId: z.string(),
  version: z.string().min(1).max(64),
});

export const acknowledgeServerUpdateInputSchema = z.strictObject({
  orgId: z.string(),
});

export const serverUpdateContract = {
  list: oc.output(serverUpdatesSchema),
  start: oc.input(startServerUpdateInputSchema).output(serverUpdateDoneSchema),
  acknowledge: oc
    .input(acknowledgeServerUpdateInputSchema)
    .output(serverUpdateDoneSchema),
};

export type ServerUpdateProgress = z.infer<typeof serverUpdateProgressSchema>;

export type OfferedServerUpdate = z.infer<typeof offeredServerUpdateSchema>;

export type OrganisationServerUpdate = z.infer<
  typeof organisationServerUpdateSchema
>;

export type ServerUpdates = z.infer<typeof serverUpdatesSchema>;

export type ServerUpdateDone = z.infer<typeof serverUpdateDoneSchema>;

export type StartServerUpdateInput = z.infer<
  typeof startServerUpdateInputSchema
>;

export type AcknowledgeServerUpdateInput = z.infer<
  typeof acknowledgeServerUpdateInputSchema
>;
