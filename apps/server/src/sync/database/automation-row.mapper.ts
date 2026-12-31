import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type { AutomationSaveArgs } from "@repo/server-contract/sync.contract";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

import type { SyncTables } from "~/sync/database/sync.tables";

const AUTOMATION_INPUTS = versionedJson(
  z.object({
    values: z.record(z.string(), z.string()),
    secrets: z.array(z.string()),
  }),
);

const AUTOMATION_AGENT = versionedJson(
  z.object({
    id: z.string(),
    model: z.string(),
    effort: z.string(),
    permissionMode: z.string(),
    fastMode: z.boolean(),
  }),
);

const AUTOMATION_TRIGGER = versionedJson(z.looseObject({ kind: z.string() }));

type AutomationFields = Omit<
  Insertable<SyncTables["automation_copy"]>,
  | "id"
  | "org_id"
  | "owner"
  | "visibility"
  | "sync_seq"
  | "created_at"
  | "updated_at"
  | "deleted_at"
>;

export class AutomationRowMapper {
  public toFields(args: AutomationSaveArgs): AutomationFields {
    return {
      name: args.name,
      flow_level: args.flowLevel,
      flow_name: args.flowName,
      repo_name: args.repoName,
      repo_remote: args.repoRemote,
      launch_text: args.launchText,
      inputs: AUTOMATION_INPUTS.stringify({
        values: args.inputs,
        secrets: args.secretInputs,
      }),
      agent:
        args.agent === undefined || args.agent === null
          ? null
          : AUTOMATION_AGENT.stringify(args.agent),
      cron: args.cron,
      ...(args.trigger === undefined
        ? {}
        : {
            trigger:
              args.trigger === null
                ? null
                : AUTOMATION_TRIGGER.stringify(args.trigger),
          }),
      enabled: args.enabled,
      device_id: args.deviceId,
      take_overs: args.takeOvers,
    };
  }

  public toArgs(
    row: Selectable<SyncTables["automation_copy"]>,
  ): Omit<AutomationSaveArgs, "id" | "createdAt" | "updatedAt" | "deletedAt"> {
    const { values, secrets } = AUTOMATION_INPUTS.parse(row.inputs);
    return {
      name: row.name,
      flowLevel: row.flow_level,
      flowName: row.flow_name,
      repoName: row.repo_name,
      repoRemote: row.repo_remote,
      launchText: row.launch_text,
      inputs: values,
      secretInputs: secrets,
      ...(row.agent === null
        ? {}
        : { agent: AUTOMATION_AGENT.parse(row.agent) }),
      cron: row.cron,
      trigger:
        row.trigger === null ? null : AUTOMATION_TRIGGER.parse(row.trigger),
      enabled: row.enabled,
      deviceId: row.device_id,
      takeOvers: row.take_overs,
    };
  }
}
