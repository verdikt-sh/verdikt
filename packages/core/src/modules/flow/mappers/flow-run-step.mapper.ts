import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type {
  RecordedAnswer,
  StepItem,
  StepOutputs,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  ANSWERER_KINDS,
  type ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { z } from "zod";

export const STEP_OUTPUTS_JSON = versionedJson<StepOutputs>(
  z.record(z.string(), z.string()),
);

interface StepInput {
  items: readonly ItemValue[] | null;
  item: StepItem | null;
  args: string | null;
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

export const STEP_INPUT_JSON = versionedJson<Omit<StepInput, "args">>(
  z.object(stepItemsSchema),
).nextVersion<StepInput>(
  z.object({ ...stepItemsSchema, args: z.string().nullable() }),
  (previous) => ({ ...previous, args: null }),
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
