import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type { KeptResults } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  RecordedAnswer,
  StepItem,
  StepOutputs,
  StepRunProps,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import { ANSWERER_KINDS } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { FlowRunUnreadableException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { ItemValue } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  CHOSEN_VERSIONS,
  type LaneConflict,
  MERGE_FAILURES,
  type MergeReport,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type { WorkflowResume } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import type { FlowRunStepTable } from "@repo/db/sqlite/tables/flow-run-step.table";
import type { Selectable } from "kysely";
import { z } from "zod";

export const STEP_OUTPUTS_JSON = versionedJson<StepOutputs>(
  z.record(z.string(), z.string()),
);

interface StepInput {
  items: readonly ItemValue[] | null;
  item: StepItem | null;
  args: string | null;
  keptFrom: string | null;
}

const itemValueSchema = z.union([
  z.string(),
  z.record(z.string(), z.unknown()),
]);

export const ITEM_JSON = versionedJson<ItemValue>(itemValueSchema);

export const ITEMS_JSON = versionedJson<readonly ItemValue[]>(
  z.array(itemValueSchema),
);

const stepItemsSchema = {
  items: z.array(itemValueSchema).nullable(),
  item: z
    .object({ index: z.number().int().nonnegative(), value: itemValueSchema })
    .nullable(),
};

export const STEP_INPUT_JSON = versionedJson<StepInput>(
  z.object({
    ...stepItemsSchema,
    args: z.string().nullable(),
    keptFrom: z.string().nullable(),
  }),
);

export const KEPT_RESULTS_JSON = versionedJson<KeptResults>(
  z.object({
    stepId: z.string(),
    items: z.array(
      z.object({
        index: z.number().int().nonnegative(),
        value: itemValueSchema,
        from: z.string(),
        outputs: z.record(z.string(), z.string()),
        startedAt: z.coerce.date(),
        endedAt: z.coerce.date(),
      }),
    ),
  }),
);

export const RECORDED_ANSWER_JSON = versionedJson<RecordedAnswer>(
  z.object({
    kind: z.enum(ANSWERER_KINDS),
    by: z.string().nullable(),
    via: z.string().nullable(),
    note: z.string().nullable(),
    script: z.string().nullable(),
    at: z.coerce.date(),
  }),
);

const VERSION_STATE = z.enum(["changed", "deleted"]);

const CONFLICT_V1 = {
  paths: z.array(z.string()),
  hunks: z.number().int().nonnegative(),
};

const CONFLICT = {
  ...CONFLICT_V1,
  marked: z.array(z.string()),
  unmarked: z.array(
    z.object({
      path: z.string(),
      paths: z.array(z.string()),
      names: z.array(z.string()),
      versions: z
        .object({ before: VERSION_STATE, lane: VERSION_STATE })
        .nullable(),
      from: z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("task") }),
          z.object({ kind: z.literal("lane"), lane: z.string() }),
        ])
        .nullable(),
      edited: z.boolean(),
      chosen: z.enum(CHOSEN_VERSIONS).nullable(),
    }),
  ),
};

function storedMergeOf<
  Conflict extends z.ZodRawShape,
  Failure extends z.ZodType,
>(conflict: Conflict, failure: Failure) {
  const withConflict = z.object(conflict).nullable().default(null);
  return z.object({
    checked: z.array(
      z.discriminatedUnion("outcome", [
        z.object({
          lane: z.string(),
          outcome: z.literal("merged"),
          conflict: withConflict,
        }),
        z.object({
          ...conflict,
          lane: z.string(),
          outcome: z.literal("conflict"),
          before: z.string(),
        }),
        z.object({
          lane: z.string(),
          outcome: z.literal("left-out"),
          conflict: withConflict,
        }),
      ]),
    ),
    commit: z.string().nullable(),
    failure: failure.nullable(),
    reopened: z.number().int().nonnegative().default(0),
  });
}

interface StoredMerge extends MergeReport {
  reopened: number;
}

type ConflictV1 = z.infer<z.ZodObject<typeof CONFLICT_V1>>;

function withMarkersOnly<Conflict extends ConflictV1>(
  conflict: Conflict,
): Conflict & Pick<LaneConflict, "marked" | "unmarked"> {
  return { ...conflict, marked: conflict.paths, unmarked: [] };
}

const MERGE_JSON = versionedJson(
  storedMergeOf(
    CONFLICT_V1,
    z.enum(["conflict", "git", "markers", "agent", "documents"]),
  ),
).nextVersion<StoredMerge>(
  storedMergeOf(CONFLICT, z.enum(MERGE_FAILURES)),
  (stored) => ({
    ...stored,
    checked: stored.checked.map((lane) =>
      lane.outcome === "conflict"
        ? withMarkersOnly(lane)
        : {
            ...lane,
            conflict:
              lane.conflict === null ? null : withMarkersOnly(lane.conflict),
          },
    ),
  }),
);

export function mergeOf(
  stored: string | null,
): Pick<StepRunProps, "merge" | "mergeReopened"> {
  if (stored === null) {
    return { merge: null, mergeReopened: 0 };
  }
  const { reopened, ...merge } = MERGE_JSON.parse(stored);
  return { merge, mergeReopened: reopened };
}

export function mergeJsonOf({
  merge,
  mergeReopened,
}: Pick<StepRunProps, "merge" | "mergeReopened">): string | null {
  return merge === null
    ? null
    : MERGE_JSON.stringify({ ...merge, reopened: mergeReopened });
}

export function workflowRunOf(
  row: Pick<
    Selectable<FlowRunStepTable>,
    "workflow_run_id" | "workflow_session_id" | "session_id"
  >,
): WorkflowResume | null {
  const runId = row.workflow_run_id;
  const sessionId = row.workflow_session_id ?? row.session_id;
  return runId === null || sessionId === null ? null : { sessionId, runId };
}

export function columnOf<T>({
  runId,
  column,
  read,
}: {
  runId: string;
  column: string;
  read: () => T;
}): T {
  try {
    return read();
  } catch (error) {
    throw new FlowRunUnreadableException(
      `the flow run ${runId} cannot be read: its ${column} does not parse`,
      {
        ...(error instanceof Error ? { cause: error } : {}),
        metadata: { runId, column },
      },
    );
  }
}

export function replacesColumnOf(
  step: Pick<StepRunEntity, "played">,
): number | null {
  const { replaces } = step.played();
  return replaces === null ? null : Number(replaces);
}
