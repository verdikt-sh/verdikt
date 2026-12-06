import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

const readingScrollSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  fingerprint: z.string(),
});

const tabSchema = z.strictObject({
  path: z.string().min(1),
  view: z.literal("source").nullable(),
  at: z.string().nullable(),
  lines: z.string().nullable(),
  scroll: readingScrollSchema.nullable(),
  thread: z.string().nullable(),
});

const taskPanelV1Schema = z.strictObject({
  tabs: z.array(tabSchema),
  active: z.string().nullable(),
  full: z.boolean(),
  dw: z.number().nullable(),
  search: z.string().nullable(),
});

const taskPanelSchema = taskPanelV1Schema.extend({
  viewPosition: z.number().nonnegative().nullable(),
});

export type PanelTab = z.infer<typeof tabSchema>;

export type TaskPanel = z.infer<typeof taskPanelSchema>;

export const TASK_PANEL_JSON = versionedJson(taskPanelV1Schema).nextVersion(
  taskPanelSchema,
  (panel): TaskPanel => ({ ...panel, viewPosition: null }),
);
