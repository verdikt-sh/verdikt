import { z } from "zod";

import { serverProcedure } from "./access.js";
import { serverUpdateErrors } from "./errors.js";

const versionSchema = z.string().min(1).max(64);

export const serverUpdateRunSchema = z.object({
  version: versionSchema,
  digest: z.string().max(200).nullable().default(null),
  state: z.enum(["updating", "failed", "done"]).catch("updating"),
  startedAt: z.iso.datetime().nullable(),
  failure: z
    .enum(["image-missing", "not-ready", "stopped", "interrupted", "unknown"])
    .catch("unknown")
    .nullable(),
});

export const serverUpdateSchema = z.object({
  version: versionSchema,
  way: z.enum(["none", "compose", "cloud-run"]).catch("none"),
  run: serverUpdateRunSchema.nullable(),
  appVersions: z.array(
    z.object({
      version: z.string().nullable(),
      devices: z.number().int().min(0),
    }),
  ),
});

export const startServerUpdateInputSchema = z.object({
  version: versionSchema,
});

export const serverUpdateContract = {
  read: serverProcedure
    .meta({ access: { permission: "server:update" } })
    .route({ method: "GET", path: "/server-update" })
    .output(serverUpdateSchema),
  start: serverProcedure
    .meta({ access: { permission: "server:update" } })
    .route({ method: "POST", path: "/server-update" })
    .errors(serverUpdateErrors)
    .input(startServerUpdateInputSchema)
    .output(z.object({})),
};

export type ServerUpdate = z.infer<typeof serverUpdateSchema>;

export type ServerUpdateRun = z.infer<typeof serverUpdateRunSchema>;

export type StartServerUpdateInput = z.infer<
  typeof startServerUpdateInputSchema
>;
