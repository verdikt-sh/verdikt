import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type {
  StepItem,
  StepOutputs,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { ItemValue } from "@repo/core/modules/flow/domain/flow/flow.types";
import { z } from "zod";

export const STEP_OUTPUTS_JSON = versionedJson<StepOutputs>(
  z.record(z.string(), z.string()),
);

interface StepInput {
  items: readonly ItemValue[] | null;
  item: StepItem | null;
}

const itemValueSchema = z.union([
  z.string(),
  z.record(z.string(), z.unknown()),
]);

export const STEP_INPUT_JSON = versionedJson<StepInput>(
  z.object({
    items: z.array(itemValueSchema).nullable(),
    item: z
      .object({ index: z.number().int().nonnegative(), value: itemValueSchema })
      .nullable(),
  }),
);
