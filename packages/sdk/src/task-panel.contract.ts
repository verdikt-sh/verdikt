import { oc } from "@orpc/contract";
import { z } from "zod";

export const readingScrollSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  fingerprint: z.string(),
});

export const tabMemorySchema = z.strictObject({
  path: z.string().min(1).max(1024),
  view: z.literal("source").nullable(),
  at: z.string().nullable(),
  lines: z.string().nullable(),
  scroll: readingScrollSchema.nullable(),
  thread: z.string().nullable(),
});

export const taskPanelSchema = z.strictObject({
  taskId: z.string().min(1),
  tabs: z.array(tabMemorySchema),
  active: z.string().nullable(),
  full: z.boolean(),
  dw: z.number().nullable(),
  search: z.string().nullable(),
  viewPosition: z.number().nonnegative().nullable().default(null),
  lastSessionId: z.string().nullable(),
  savedAt: z.number().int().nonnegative(),
});

export const taskPanelListSchema = z.strictObject({
  panels: z.array(taskPanelSchema),
});

export const taskPanelDoneSchema = z.null();

export const taskPanelContract = {
  list: oc.output(taskPanelListSchema),
  keep: oc.input(taskPanelSchema).output(taskPanelDoneSchema),
};

export type ReadingScroll = z.infer<typeof readingScrollSchema>;
export type TabMemory = z.infer<typeof tabMemorySchema>;
export type TaskPanel = z.infer<typeof taskPanelSchema>;
export type TaskPanelList = z.infer<typeof taskPanelListSchema>;
export type TaskPanelDone = z.infer<typeof taskPanelDoneSchema>;
