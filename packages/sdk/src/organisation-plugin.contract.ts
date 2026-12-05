import { oc } from "@orpc/contract";
import { z } from "zod";

export const organisationPluginDoneSchema = z.null();

export const organisationPluginContract = {
  refresh: oc.output(organisationPluginDoneSchema),
};

export type OrganisationPluginDone = z.infer<
  typeof organisationPluginDoneSchema
>;
