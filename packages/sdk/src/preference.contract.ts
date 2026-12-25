import { oc } from "@orpc/contract";
import { z } from "zod";

export const themeSchema = z.enum(["system", "light", "dark"]);

export const firstLaunchSchema = z.enum(["pending", "done"]);

export const modelSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][\w.:@/[\]-]*$/u);

export const effortSchema = z.enum(["low", "medium", "high", "xhigh", "max"]);

export const permissionModeSchema = z.enum([
  "own",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
]);

export const reportWriterSchema = z.enum(["claude", "as-is"]);

export const shortcutChordSchema = z.strictObject({
  key: z.string().min(1).max(32),
  code: z.string().min(1).max(32),
  match: z.enum(["key", "code"]),
  meta: z.boolean(),
  alt: z.boolean(),
  shift: z.boolean(),
  ctrl: z.boolean(),
});

export const shortcutOverridesSchema = z.partialRecord(
  z.enum(["darwin", "linux"]),
  z.record(z.string().min(1).max(64), z.array(shortcutChordSchema).max(4)),
);

export const preferencesSchema = z.strictObject({
  theme: themeSchema,
  firstLaunch: firstLaunchSchema,
  lastRepo: z.uuid().nullable(),
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
  notifyReplyFinished: z.boolean(),
  notifyNeedsYou: z.boolean(),
  notifyFlows: z.boolean(),
  notifyComments: z.boolean(),
  notifyStorage: z.boolean(),
  notificationSound: z.boolean(),
  reportWriter: reportWriterSchema,
  reportPostsWithGh: z.boolean(),
  reportAttachesActions: z.boolean(),
  currentOrganisation: z.uuid().nullable(),
  shortcuts: shortcutOverridesSchema,
});

export const setPreferenceInputSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("theme"), value: themeSchema }),
  z.object({ name: z.literal("firstLaunch"), value: z.literal("done") }),
  z.object({ name: z.literal("lastRepo"), value: z.uuid() }),
  z.object({ name: z.literal("model"), value: modelSchema }),
  z.object({ name: z.literal("effort"), value: effortSchema }),
  z.object({ name: z.literal("permissionMode"), value: permissionModeSchema }),
  z.object({ name: z.literal("fastMode"), value: z.boolean() }),
  z.object({ name: z.literal("notifyReplyFinished"), value: z.boolean() }),
  z.object({ name: z.literal("notifyNeedsYou"), value: z.boolean() }),
  z.object({ name: z.literal("notifyFlows"), value: z.boolean() }),
  z.object({ name: z.literal("notifyComments"), value: z.boolean() }),
  z.object({ name: z.literal("notifyStorage"), value: z.boolean() }),
  z.object({ name: z.literal("notificationSound"), value: z.boolean() }),
  z.object({ name: z.literal("reportWriter"), value: reportWriterSchema }),
  z.object({ name: z.literal("reportPostsWithGh"), value: z.boolean() }),
  z.object({ name: z.literal("reportAttachesActions"), value: z.boolean() }),
  z.object({
    name: z.literal("currentOrganisation"),
    value: z.uuid().nullable(),
  }),
  z.object({ name: z.literal("shortcuts"), value: shortcutOverridesSchema }),
]);

export const preferenceDoneSchema = z.null();

export const preferenceContract = {
  get: oc.output(preferencesSchema),
  set: oc.input(setPreferenceInputSchema).output(preferenceDoneSchema),
};

export type Theme = z.infer<typeof themeSchema>;
export type FirstLaunch = z.infer<typeof firstLaunchSchema>;
export type Model = z.infer<typeof modelSchema>;
export type Effort = z.infer<typeof effortSchema>;
export type PermissionMode = z.infer<typeof permissionModeSchema>;
export type ReportWriter = z.infer<typeof reportWriterSchema>;
export type ShortcutChord = z.infer<typeof shortcutChordSchema>;
export type ShortcutOverrides = z.infer<typeof shortcutOverridesSchema>;
export type Preferences = z.infer<typeof preferencesSchema>;
export type SetPreferenceInput = z.infer<typeof setPreferenceInputSchema>;
export type PreferenceDone = z.infer<typeof preferenceDoneSchema>;
