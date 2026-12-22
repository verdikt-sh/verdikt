import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type { KeptResults } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type {
  RecordedAnswer,
  StepItem,
  StepOutputs,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { ANSWERER_KINDS } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type { ItemValue } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  MERGE_FAILURES,
  type MergeReport,
} from "@repo/core/modules/flow/domain/flow/merge.types";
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

const stepItemsSchema = {
  items: z.array(itemValueSchema).nullable(),
  item: z
    .object({ index: z.number().int().nonnegative(), value: itemValueSchema })
    .nullable(),
};

export const STEP_INPUT_JSON = versionedJson<
  Omit<StepInput, "args" | "keptFrom">
>(z.object(stepItemsSchema))
  .nextVersion<Omit<StepInput, "keptFrom">>(
    z.object({ ...stepItemsSchema, args: z.string().nullable() }),
    (previous) => ({ ...previous, args: null }),
  )
  .nextVersion<StepInput>(
    z.object({
      ...stepItemsSchema,
      args: z.string().nullable(),
      keptFrom: z.string().nullable(),
    }),
    (previous) => ({ ...previous, keptFrom: null }),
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

const LANE_CONFLICT = z
  .object({
    paths: z.array(z.string()),
    hunks: z.number().int().nonnegative(),
  })
  .nullable()
  .default(null);

export const MERGE_JSON = versionedJson<MergeReport>(
  z.object({
    checked: z.array(
      z.discriminatedUnion("outcome", [
        z.object({
          lane: z.string(),
          outcome: z.literal("merged"),
          conflict: LANE_CONFLICT,
        }),
        z.object({
          lane: z.string(),
          outcome: z.literal("conflict"),
          paths: z.array(z.string()),
          hunks: z.number().int().nonnegative(),
          before: z.string(),
        }),
        z.object({
          lane: z.string(),
          outcome: z.literal("left-out"),
          conflict: LANE_CONFLICT,
        }),
      ]),
    ),
    commit: z.string().nullable(),
    failure: z.enum(MERGE_FAILURES).nullable(),
  }),
);
