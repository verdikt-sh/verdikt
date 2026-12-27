import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { LABEL_ORIGINS } from "./label.js";

export const labelSchema = z.strictObject({
  key: z.string(),
  value: z.string().nullable(),
});

export const taskLabelSchema = labelSchema.extend({
  origin: z.enum(LABEL_ORIGINS),
  by: z.string().nullable(),
});

export const labelSpaceSchema = z.object({ orgId: z.uuid().nullable() });

export const labelledTaskSchema = z.strictObject({
  taskId: z.string(),
  editable: z.boolean(),
  labels: z.array(taskLabelSchema),
});

export const labelledTasksSchema = z.strictObject({
  tasks: z.array(labelledTaskSchema),
});

export const usedLabelSchema = z.strictObject({
  label: labelSchema,
  tasks: z.number().int().positive(),
});

export const usedLabelsSchema = z.strictObject({
  labels: z.array(usedLabelSchema),
});

export const setLabelsInputSchema = z.object({
  taskId: z.uuid(),
  set: z.array(labelSchema),
  remove: z.array(z.string()),
});

export const labelDoneSchema = z.null();

export const labelsChangeSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
});

export const labelContract = {
  tasks: oc.input(labelSpaceSchema).output(labelledTasksSchema),
  used: oc.input(labelSpaceSchema).output(usedLabelsSchema),
  set: oc.input(setLabelsInputSchema).output(labelDoneSchema),
  watchChanges: oc.output(eventIterator(labelsChangeSchema)),
};

export type LabelSpaceInput = z.infer<typeof labelSpaceSchema>;
export type LabelledTask = z.infer<typeof labelledTaskSchema>;
export type LabelledTasks = z.infer<typeof labelledTasksSchema>;
export type UsedLabel = z.infer<typeof usedLabelSchema>;
export type UsedLabels = z.infer<typeof usedLabelsSchema>;
export type SetLabelsInput = z.infer<typeof setLabelsInputSchema>;
export type LabelDone = z.infer<typeof labelDoneSchema>;
export type LabelsChange = z.infer<typeof labelsChangeSchema>;
