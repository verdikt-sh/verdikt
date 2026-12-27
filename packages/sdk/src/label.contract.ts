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

export const foundLabelSchema = labelSchema.extend({ by: z.string() });

export const flowLabelSchema = z.strictObject({
  key: z.string(),
  value: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("text"),
      text: z.string().nullable(),
    }),
    z.strictObject({ kind: z.literal("input"), name: z.string() }),
    z.strictObject({
      kind: z.literal("output"),
      step: z.string(),
      key: z.string(),
    }),
  ]),
});

export const labelSpaceSchema = z.object({ orgId: z.uuid().nullable() });

export const labelledTaskSchema = z.strictObject({
  taskId: z.string(),
  editable: z.boolean(),
  nameable: z.boolean(),
  labels: z.array(taskLabelSchema),
  found: z.array(foundLabelSchema),
});

export const labelledTasksSchema = z.strictObject({
  tasks: z.array(labelledTaskSchema),
});

export const usedLabelSchema = z.strictObject({
  label: labelSchema,
  tasks: z.number().int().positive(),
});

export const labelNowSchema = z.strictObject({
  label: labelSchema,
  now: labelSchema,
});

export const usedLabelsSchema = z.strictObject({
  labels: z.array(usedLabelSchema),
  renamed: z.array(labelNowSchema),
});

export const setLabelsInputSchema = z.object({
  taskId: z.uuid(),
  set: z.array(labelSchema),
  remove: z.array(z.string()),
});

export const dismissFoundLabelInputSchema = z.object({
  taskId: z.uuid(),
  key: z.string(),
});

export const labelDoneSchema = z.null();

export const renameLabelInputSchema = labelSpaceSchema.extend({
  from: labelSchema,
  to: labelSchema,
});

export const hideLabelInputSchema = labelSpaceSchema.extend({
  label: labelSchema,
});

export const labelNameUndoSchema = z.strictObject({
  before: labelSchema.extend({
    toKey: z.string().nullable(),
    toValue: z.string().nullable(),
    hiddenBefore: z.iso.datetime().nullable(),
    namedAt: z.iso.datetime(),
    deleted: z.boolean(),
  }),
  changedAt: z.iso.datetime(),
});

export const hiddenLabelSchema = z.strictObject({
  tasks: z.number().int().nonnegative(),
  undo: z.array(labelNameUndoSchema),
});

export const renamedLabelSchema = hiddenLabelSchema.extend({
  to: labelSchema,
  merged: z.boolean(),
});

export const undoLabelNamesInputSchema = labelSpaceSchema.extend({
  undo: z.array(labelNameUndoSchema),
});

export const labelsChangeSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
});

export const labelContract = {
  tasks: oc.input(labelSpaceSchema).output(labelledTasksSchema),
  used: oc.input(labelSpaceSchema).output(usedLabelsSchema),
  set: oc.input(setLabelsInputSchema).output(labelDoneSchema),
  dismissFound: oc.input(dismissFoundLabelInputSchema).output(labelDoneSchema),
  rename: oc.input(renameLabelInputSchema).output(renamedLabelSchema),
  hide: oc.input(hideLabelInputSchema).output(hiddenLabelSchema),
  undoNames: oc.input(undoLabelNamesInputSchema).output(labelDoneSchema),
  watchChanges: oc.output(eventIterator(labelsChangeSchema)),
};

export type LabelSpaceInput = z.infer<typeof labelSpaceSchema>;
export type LabelledTask = z.infer<typeof labelledTaskSchema>;
export type LabelledTasks = z.infer<typeof labelledTasksSchema>;
export type UsedLabel = z.infer<typeof usedLabelSchema>;
export type LabelNow = z.infer<typeof labelNowSchema>;
export type UsedLabels = z.infer<typeof usedLabelsSchema>;
export type SetLabelsInput = z.infer<typeof setLabelsInputSchema>;
export type FoundLabel = z.infer<typeof foundLabelSchema>;
export type DismissFoundLabelInput = z.infer<
  typeof dismissFoundLabelInputSchema
>;
export type RenameLabelInput = z.infer<typeof renameLabelInputSchema>;
export type RenamedLabel = z.infer<typeof renamedLabelSchema>;
export type HideLabelInput = z.infer<typeof hideLabelInputSchema>;
export type HiddenLabel = z.infer<typeof hiddenLabelSchema>;
export type LabelNameUndo = z.infer<typeof labelNameUndoSchema>;
export type UndoLabelNamesInput = z.infer<typeof undoLabelNamesInputSchema>;
export type LabelDone = z.infer<typeof labelDoneSchema>;
export type LabelsChange = z.infer<typeof labelsChangeSchema>;
