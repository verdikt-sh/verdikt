import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { OrganizationCheckRunner } from "@repo/host/command/runners/organization/organization-check.runner";
import { OrganizationConnectRunner } from "@repo/host/command/runners/organization/organization-connect.runner";
import { OrganizationJoinRunner } from "@repo/host/command/runners/organization/organization-join.runner";
import { OrganizationListRunner } from "@repo/host/command/runners/organization/organization-list.runner";
import { OrganizationUpdateRunner } from "@repo/host/command/runners/organization/organization-update.runner";
import { OrganizationUpdatesRunner } from "@repo/host/command/runners/organization/organization-updates.runner";

export const organizationRunners: RunnersOf<"organization"> = {
  "organization disconnect": fromCard("organization disconnect"),
  "organization list": new OrganizationListRunner(),
  "organization connect": new OrganizationConnectRunner(),
  "organization check": new OrganizationCheckRunner(),
  "organization join": new OrganizationJoinRunner(),
  "organization update": new OrganizationUpdateRunner(),
  "organization updates": new OrganizationUpdatesRunner(),
};
