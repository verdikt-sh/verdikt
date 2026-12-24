import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { TaskActivityAggregate } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";
import {
  RUN_STATUSES,
  type TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import type { TaskActivityTable } from "@repo/db/synced/tables/task-activity.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

export const ACTIVITY_KEYS = [
  "flow_name",
  "personal",
  "run_status",
  "step_name",
  "step_round",
  "step_index",
  "step_count",
  "sessions",
  "working",
  "needs_input",
  "failed",
] as const satisfies readonly (keyof Selectable<TaskActivityTable>)[];

export type ActivityKey = (typeof ACTIVITY_KEYS)[number];

export type ActivityFields = Pick<Selectable<TaskActivityTable>, ActivityKey>;

export type TaskActivitySaveArgs = {
  id: string;
  visibility: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  flowName: string | null;
  personal: boolean;
  runStatus: string | null;
  stepName: string | null;
  stepRound: number;
  stepIndex: number;
  stepCount: number;
  sessions: number;
  working: number;
  needsInput: number;
  failed: number;
};

export interface MemberActivity {
  id: string;
  owner: string;
  updatedAt: Date;
  deleted: boolean;
  fields: ActivityFields;
}

const instant = z.iso.datetime().transform((value) => new Date(value));

const count = z.number().int().min(0);

const MEMBER_ACTIVITY = z
  .object({
    id: z.string().min(1),
    owner: z.string().min(1),
    updatedAt: instant,
    deletedAt: instant.nullable(),
    flowName: z.string().min(1).nullable(),
    personal: z.boolean(),
    runStatus: z.string().min(1).nullable(),
    stepName: z.string().min(1).nullable(),
    stepRound: count,
    stepIndex: count,
    stepCount: count,
    sessions: count,
    working: count,
    needsInput: count,
    failed: count,
  })
  .refine(
    ({ personal, flowName, stepName }) =>
      !personal || (flowName === null && stepName === null),
  );

function runStatusOf(stored: string | null) {
  return RUN_STATUSES.find((status) => status === stored) ?? null;
}

export function fieldsOf(activity: TaskActivity): ActivityFields {
  const { flow } = activity;
  return {
    flow_name: flow?.name ?? null,
    personal: flow?.personal ?? false,
    run_status: flow?.status ?? null,
    step_name: flow?.step ?? null,
    step_round: flow?.round ?? 0,
    step_index: flow?.index ?? 0,
    step_count: flow?.count ?? 0,
    sessions: activity.sessions,
    working: activity.working,
    needs_input: activity.needsInput,
    failed: activity.failed,
  };
}

export function activityOf(fields: ActivityFields): TaskActivity {
  const status = runStatusOf(fields.run_status);
  return {
    flow:
      status === null
        ? null
        : {
            name: fields.flow_name,
            personal: fields.personal,
            status,
            step: fields.step_name,
            round: fields.step_round,
            index: fields.step_index,
            count: fields.step_count,
            paused: false,
          },
    sessions: fields.sessions,
    working: fields.working,
    needsInput: fields.needs_input,
    failed: fields.failed,
    unread: 0,
  };
}

export function argsOf(
  row: ActivityFields & {
    id: string;
    visibility: string;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
  },
): TaskActivitySaveArgs {
  return {
    id: row.id,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
    flowName: row.flow_name,
    personal: row.personal,
    runStatus: row.run_status,
    stepName: row.step_name,
    stepRound: row.step_round,
    stepIndex: row.step_index,
    stepCount: row.step_count,
    sessions: row.sessions,
    working: row.working,
    needsInput: row.needs_input,
    failed: row.failed,
  };
}

export function memberActivityOf(
  row: Readonly<Record<string, unknown>>,
): MemberActivity | null {
  const parsed = MEMBER_ACTIVITY.safeParse(row);
  if (!parsed.success) {
    return null;
  }
  const { data } = parsed;
  return {
    id: data.id,
    owner: data.owner,
    updatedAt: data.updatedAt,
    deleted: data.deletedAt !== null,
    fields: {
      flow_name: data.flowName,
      personal: data.personal,
      run_status: data.runStatus,
      step_name: data.stepName,
      step_round: data.stepRound,
      step_index: data.stepIndex,
      step_count: data.stepCount,
      sessions: data.sessions,
      working: data.working,
      needs_input: data.needsInput,
      failed: data.failed,
    },
  };
}

export class TaskActivityMapper implements PersistenceMapper<
  TaskActivityAggregate,
  TaskActivityTable
> {
  public toDomain(row: Selectable<TaskActivityTable>): TaskActivityAggregate {
    return new TaskActivityAggregate({
      id: row.id,
      props: {
        orgId: row.org_id,
        owner: row.owner,
        visibility: row.visibility,
        shared: activityOf(row),
        deletedAt: row.deleted_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    activity: TaskActivityAggregate,
  ): Insertable<TaskActivityTable> {
    return {
      id: activity.id,
      org_id: activity.orgId,
      owner: activity.owner,
      visibility: activity.visibility,
      created_at: activity.createdAt,
      updated_at: activity.updatedAt,
      deleted_at: activity.deletedAt,
      ...fieldsOf(activity.shared),
    };
  }
}
