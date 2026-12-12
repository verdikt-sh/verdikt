import { oc } from "@orpc/contract";
import { z } from "zod";

export const openInAppKindSchema = z.enum(["editor", "finder", "terminal"]);

export const openInAppItemSchema = z.strictObject({
  id: z.string(),
  kind: openInAppKindSchema,
  name: z.string(),
  hidden: z.boolean(),
});

export const customCommandItemSchema = z.strictObject({
  id: z.string(),
  kind: z.literal("command"),
  name: z.string().trim().min(1),
  command: z.string().trim().min(1),
});

export const openInItemSchema = z.discriminatedUnion("kind", [
  openInAppItemSchema,
  customCommandItemSchema,
]);

export const openInListSchema = z.strictObject({
  items: z.array(openInItemSchema),
  detected: z.boolean(),
});

export const saveOpenInInputSchema = z.strictObject({
  items: z.array(openInItemSchema),
});

export const openInDoneSchema = z.null();

export const openTaskInputSchema = z.strictObject({
  taskId: z.uuid(),
  itemId: z.string().min(1),
});

export const openInOpenedSchema = z.strictObject({
  shown: z.string(),
});

export const openWithSchema = z.enum(["editor", "default-app", "file-manager"]);

export const openFileInputSchema = z.strictObject({
  taskId: z.uuid(),
  path: z.string().min(1),
  with: openWithSchema.nullable(),
});

export const openFileResultSchema = z.strictObject({
  outcome: z.enum(["opened", "not-found"]),
  name: z.string().nullable(),
  shown: z.string().nullable(),
});

export const openInContract = {
  list: oc.output(openInListSchema),
  save: oc.input(saveOpenInInputSchema).output(openInDoneSchema),
  openTask: oc.input(openTaskInputSchema).output(openInOpenedSchema),
  openFile: oc.input(openFileInputSchema).output(openFileResultSchema),
};

export type OpenInAppKind = z.infer<typeof openInAppKindSchema>;
export type OpenInAppItem = z.infer<typeof openInAppItemSchema>;
export type CustomCommandItem = z.infer<typeof customCommandItemSchema>;
export type OpenInItem = z.infer<typeof openInItemSchema>;
export type OpenInList = z.infer<typeof openInListSchema>;
export type SaveOpenInInput = z.infer<typeof saveOpenInInputSchema>;
export type OpenInDone = z.infer<typeof openInDoneSchema>;
export type OpenTaskInput = z.infer<typeof openTaskInputSchema>;
export type OpenInOpened = z.infer<typeof openInOpenedSchema>;
export type OpenWith = z.infer<typeof openWithSchema>;
export type OpenFileInput = z.infer<typeof openFileInputSchema>;
export type OpenFileResult = z.infer<typeof openFileResultSchema>;
