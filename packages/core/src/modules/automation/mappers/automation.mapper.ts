import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import {
  type AutomationFlowLevel,
  type AutomationInputFault,
  type AutomationInputs,
  type AutomationPause,
  INPUT_FAULT_KINDS,
  PAUSE_REASONS,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import type { AutomationTable } from "@repo/db/sqlite/tables/automation.table";
import type { Selectable } from "kysely";
import { z } from "zod";

type StoredAutomation = Selectable<AutomationTable>;

const LEVELS: readonly AutomationFlowLevel[] = ["project", "personal"];

const INPUTS_JSON = versionedJson<AutomationInputs>(
  z.object({
    values: z.record(z.string(), z.string()),
    secrets: z.array(z.string()),
  }),
);

const FAULTS_JSON = versionedJson<readonly AutomationInputFault[]>(
  z.array(
    z.object({
      name: z.string(),
      label: z.string().nullable(),
      kind: z.enum(INPUT_FAULT_KINDS),
    }),
  ),
);

function levelOf(stored: string): AutomationFlowLevel {
  const level = LEVELS.find((each) => each === stored);
  if (level === undefined) {
    throw new ArgumentInvalidException(`no flow level is called ${stored}`);
  }
  return level;
}

function pauseOf(row: StoredAutomation): AutomationPause | null {
  const reason = PAUSE_REASONS.find((each) => each === row.paused_reason);
  return reason === undefined
    ? null
    : {
        reason,
        inputs:
          row.paused_inputs === null
            ? []
            : FAULTS_JSON.parse(row.paused_inputs),
        problem: row.paused_problem,
      };
}

export class AutomationMapper implements PersistenceMapper<
  AutomationAggregate,
  StoredAutomation
> {
  public toDomain(row: StoredAutomation): AutomationAggregate {
    return new AutomationAggregate({
      id: row.id,
      props: {
        orgId: row.org_id,
        owner: row.owner,
        name: row.name,
        flow: { level: levelOf(row.flow_level), name: row.flow_name },
        repo: {
          id: row.repo_id,
          name: row.repo_name,
          remote: row.repo_remote,
        },
        launchText: row.launch_text,
        inputs: INPUTS_JSON.parse(row.inputs),
        cron: row.cron,
        enabled: row.enabled,
        checkedUntil: row.checked_until,
        pause: pauseOf(row),
        deletedAt: row.deleted_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(automation: AutomationAggregate): StoredAutomation {
    const { pause } = automation;
    return {
      id: automation.id,
      org_id: automation.orgId,
      owner: automation.owner,
      name: automation.name,
      flow_level: automation.flow.level,
      flow_name: automation.flow.name,
      repo_id: automation.repo.id,
      repo_name: automation.repo.name,
      repo_remote: automation.repo.remote,
      launch_text: automation.launchText,
      inputs: INPUTS_JSON.stringify(automation.inputs),
      cron: automation.cron,
      enabled: automation.enabled,
      checked_until: automation.checkedUntil,
      paused_reason: pause?.reason ?? null,
      paused_inputs:
        pause === null || pause.inputs.length === 0
          ? null
          : FAULTS_JSON.stringify(pause.inputs),
      paused_problem: pause?.problem ?? null,
      created_at: automation.createdAt,
      updated_at: automation.updatedAt,
      deleted_at: automation.deletedAt,
    };
  }
}
