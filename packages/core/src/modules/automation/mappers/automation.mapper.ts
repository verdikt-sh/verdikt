import { isDeepStrictEqual } from "node:util";

import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import {
  type AutomationAgent,
  type AutomationCopy,
  type AutomationFlowLevel,
  type AutomationInputFault,
  type AutomationInputs,
  type AutomationPause,
  type AutomationStart,
  type AutomationToolLevel,
  type AutomationTrigger,
  INPUT_FAULT_KINDS,
  PAUSE_REASONS,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import {
  SESSION_EFFORTS,
  SESSION_PERMISSION_MODES,
} from "@repo/core/modules/session/session.service";
import type { AutomationTable } from "@repo/db/sqlite/tables/automation.table";
import type { Selectable } from "kysely";
import { z } from "zod";

type StoredAutomation = Selectable<AutomationTable>;

const FLOW_LEVELS: readonly AutomationFlowLevel[] = ["project", "personal"];

const TOOL_LEVELS: readonly AutomationToolLevel[] = ["project", "personal"];

const INPUTS_JSON = versionedJson<AutomationInputs>(
  z.object({
    values: z.record(z.string(), z.string()),
    secrets: z.array(z.string()),
  }),
);

const automationAgentSchema = z.object({
  id: z.string().min(1),
  model: z.string().min(1),
  effort: z.enum(SESSION_EFFORTS).catch("high"),
  permissionMode: z.enum(SESSION_PERMISSION_MODES).catch("ask"),
  fastMode: z.boolean().catch(false),
});

const AGENT_JSON = versionedJson<AutomationAgent>(automationAgentSchema);

const NEVER_DUE = "0 0 30 2 *";

const automationTriggerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("tool"),
    tool: z.object({ level: z.enum(TOOL_LEVELS), name: z.string().min(1) }),
    values: z.record(z.string(), z.string()),
    whose: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("mine") }),
      z.object({ kind: z.literal("chosen"), people: z.array(z.string()) }),
      z.object({ kind: z.literal("everyone") }),
    ]),
    fills: z.object({
      inputs: z.record(z.string(), z.string()),
      launchText: z.string().nullable(),
    }),
    everyMinutes: z.number().int().positive(),
  }),
]);

const TRIGGER_JSON = versionedJson<AutomationTrigger>(automationTriggerSchema);

const FAULTS_JSON = versionedJson<readonly AutomationInputFault[]>(
  z.array(
    z.object({
      name: z.string(),
      label: z.string().nullable(),
      kind: z.enum(INPUT_FAULT_KINDS),
    }),
  ),
);

type SentStart =
  | { cron: string; trigger: AutomationTrigger | null }
  | { cron: string };

export type AutomationSaveArgs = SentStart & {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  name: string;
  flowLevel: string;
  flowName: string;
  repoName: string;
  repoRemote: string | null;
  launchText: string | null;
  inputs: Record<string, string>;
  secretInputs: string[];
  agent: AutomationAgent | null;
  enabled: boolean;
  deviceId: string;
  takeOvers: number;
};

export const COPIED_KEYS = [
  "id",
  "created_at",
  "updated_at",
  "deleted_at",
  "name",
  "flow_level",
  "flow_name",
  "repo_name",
  "repo_remote",
  "launch_text",
  "inputs",
  "agent",
  "cron",
  "trigger",
  "enabled",
  "device_id",
  "take_overs",
] as const satisfies readonly (keyof AutomationTable)[];

type CopiedRow = Pick<
  Selectable<AutomationTable>,
  (typeof COPIED_KEYS)[number]
>;

export interface ReceivedRow {
  orgId: string;
  deviceId: string;
  row: Readonly<Record<string, unknown>>;
}

const instant = z.iso.datetime().transform((value) => new Date(value));

const RECEIVED = z.object({
  id: z.uuid(),
  owner: z.string().min(1),
  createdAt: instant,
  updatedAt: instant,
  deletedAt: instant.nullable(),
  name: z.string().min(1),
  flowLevel: z.enum(FLOW_LEVELS),
  flowName: z.string().min(1),
  repoName: z.string().min(1),
  repoRemote: z.string().min(1).nullable(),
  launchText: z.string().nullable(),
  inputs: z.record(z.string(), z.string()),
  secretInputs: z.array(z.string()),
  agent: automationAgentSchema.nullish().catch(null),
  cron: z.string().min(1),
  trigger: z.unknown().optional(),
  enabled: z.boolean(),
  deviceId: z.string().min(1),
  takeOvers: z.number().int().min(0),
});

function levelOf(stored: string): AutomationFlowLevel {
  const level = FLOW_LEVELS.find((each) => each === stored);
  if (level === undefined) {
    throw new ArgumentInvalidException(`no flow level is called ${stored}`);
  }
  return level;
}

function startsOf({
  cron,
  trigger,
}: Pick<StoredAutomation, "cron" | "trigger">): AutomationStart {
  return trigger === null
    ? { kind: "schedule", cron }
    : TRIGGER_JSON.parse(trigger);
}

function storedStart(
  starts: AutomationStart,
): Pick<StoredAutomation, "cron" | "trigger"> {
  return starts.kind === "schedule"
    ? { cron: starts.cron, trigger: null }
    : { cron: NEVER_DUE, trigger: TRIGGER_JSON.stringify(starts) };
}

function readTrigger(trigger: unknown): AutomationTrigger | null {
  const parsed = automationTriggerSchema.safeParse(trigger);
  return parsed.success && isDeepStrictEqual(parsed.data, trigger)
    ? parsed.data
    : null;
}

function copiedStart({
  cron,
  trigger,
}: Pick<
  z.infer<typeof RECEIVED>,
  "cron" | "trigger"
>): AutomationCopy["starts"] {
  if (trigger === undefined) {
    return { kind: "cron-alone", cron };
  }
  return trigger === null
    ? { kind: "schedule", cron }
    : (readTrigger(trigger) ?? { kind: "schedule", cron: NEVER_DUE });
}

function sentStart({
  cron,
  trigger,
}: Pick<CopiedRow, "cron" | "trigger">): SentStart {
  if (trigger === null) {
    return cron === NEVER_DUE ? { cron } : { cron, trigger };
  }
  return { cron, trigger: TRIGGER_JSON.parse(trigger) };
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
        agent: row.agent === null ? null : AGENT_JSON.parse(row.agent),
        starts: startsOf(row),
        enabled: row.enabled,
        deviceId: row.device_id,
        takeOvers: row.take_overs,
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
      agent:
        automation.agent === null
          ? null
          : AGENT_JSON.stringify(automation.agent),
      ...storedStart(automation.starts),
      enabled: automation.enabled,
      device_id: automation.deviceId,
      take_overs: automation.takeOvers,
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

  public toArgs(row: CopiedRow, deviceId: string): AutomationSaveArgs {
    const { values, secrets } = INPUTS_JSON.parse(row.inputs);
    return {
      id: row.id,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      deletedAt: row.deleted_at?.toISOString() ?? null,
      name: row.name,
      flowLevel: row.flow_level,
      flowName: row.flow_name,
      repoName: row.repo_name,
      repoRemote: row.repo_remote,
      launchText: row.launch_text,
      inputs: Object.fromEntries(
        Object.entries(values).filter(([name]) => !secrets.includes(name)),
      ),
      secretInputs: [...secrets],
      agent: row.agent === null ? null : AGENT_JSON.parse(row.agent),
      ...sentStart(row),
      enabled: row.enabled,
      deviceId: row.device_id ?? deviceId,
      takeOvers: row.take_overs,
    };
  }

  public toCopy({ orgId, deviceId, row }: ReceivedRow): AutomationCopy | null {
    const parsed = RECEIVED.safeParse(row);
    if (!parsed.success) {
      return null;
    }
    const { data } = parsed;
    return {
      id: data.id,
      orgId,
      owner: data.owner,
      name: data.name,
      flow: { level: data.flowLevel, name: data.flowName },
      repo: { name: data.repoName, remote: data.repoRemote },
      launchText: data.launchText,
      inputs: { values: data.inputs, secrets: data.secretInputs },
      agent: data.agent ?? null,
      starts: copiedStart(data),
      enabled: data.enabled,
      deviceId: data.deviceId === deviceId ? null : data.deviceId,
      takeOvers: data.takeOvers,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      deletedAt: data.deletedAt,
    };
  }
}
