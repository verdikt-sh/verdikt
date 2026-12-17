import { z } from "zod";

import { serverProcedure } from "./access.js";
import { flowStepStartsErrors } from "./errors.js";
import {
  FLOW_STEP_STARTS_LARGEST_BATCH,
  sharedFlowStepStartSchema,
} from "./shared-flow-step-start.js";

const flowStepStartsInputSchema = z.object({
  starts: z
    .array(sharedFlowStepStartSchema)
    .max(FLOW_STEP_STARTS_LARGEST_BATCH),
});

const flowStepStartsStoredSchema = z.object({
  stored: z.number().int().min(0),
});

export const flowStepStartsContract = {
  append: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/flow-step-starts" })
    .errors(flowStepStartsErrors)
    .input(flowStepStartsInputSchema)
    .output(flowStepStartsStoredSchema),
};

export type FlowStepStartsInput = z.infer<typeof flowStepStartsInputSchema>;

export type FlowStepStartsStored = z.infer<typeof flowStepStartsStoredSchema>;
