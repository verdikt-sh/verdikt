import { oc } from "@orpc/contract";
import { z } from "zod";

export const commandInstallSchema = z.strictObject({
  name: z.string(),
  state: z.enum(["absent", "installed", "moved", "in-the-way"]),
  file: z.string(),
  onPath: z.boolean(),
  pathLine: z.string().nullable(),
});

export const commandInstallContract = {
  get: oc.output(commandInstallSchema),
  install: oc.output(commandInstallSchema),
  remove: oc.output(commandInstallSchema),
};

export type CommandInstall = z.infer<typeof commandInstallSchema>;
