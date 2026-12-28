import { oc } from "@orpc/contract";
import { z } from "zod";

import { DARK_THEMES, LIGHT_THEMES } from "./themes.gen.js";

export const themeModeSchema = z.enum(["system", "light", "dark"]);

export const lightThemeSchema = z.enum(LIGHT_THEMES);

export const darkThemeSchema = z.enum(DARK_THEMES);

export const firstLaunchSchema = z.enum(["pending", "done"]);

export const agentIdSchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9-]*$/u);

export const modelSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][\w.:@/[\]-]*$/u);

export const effortSchema = z.enum([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent",
]);

export const permissionModeSchema = z.enum([
  "own",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
]);

export const agentChoiceSchema = z.strictObject({
  model: modelSchema,
  effort: effortSchema.nullable(),
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
});

export const agentChoicesSchema = z.record(agentIdSchema, agentChoiceSchema);

export const reportWriterSchema = z.enum(["agent", "as-is"]);

export const shortcutChordSchema = z.strictObject({
  key: z.string().min(1).max(32),
  code: z.string().min(1).max(32),
  match: z.enum(["key", "code"]),
  meta: z.boolean(),
  alt: z.boolean(),
  shift: z.boolean(),
  ctrl: z.boolean(),
});

export const shortcutChangesSchema = z.partialRecord(
  z.enum(["darwin", "linux"]),
  z.record(z.string().min(1).max(64), z.array(shortcutChordSchema).max(4)),
);

export const preferencesSchema = z.strictObject({
  theme: themeModeSchema,
  lightTheme: lightThemeSchema,
  darkTheme: darkThemeSchema,
  firstLaunch: firstLaunchSchema,
  lastRepo: z.uuid().nullable(),
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
  agent: agentIdSchema.nullable(),
  defaultAgent: agentIdSchema.nullable(),
  agentChoices: agentChoicesSchema,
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
  shortcuts: shortcutChangesSchema,
});

export const setPreferenceInputSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("theme"), value: themeModeSchema }),
  z.object({ name: z.literal("lightTheme"), value: lightThemeSchema }),
  z.object({ name: z.literal("darkTheme"), value: darkThemeSchema }),
  z.object({ name: z.literal("firstLaunch"), value: z.literal("done") }),
  z.object({ name: z.literal("lastRepo"), value: z.uuid() }),
  z.object({ name: z.literal("model"), value: modelSchema }),
  z.object({ name: z.literal("effort"), value: effortSchema }),
  z.object({ name: z.literal("permissionMode"), value: permissionModeSchema }),
  z.object({ name: z.literal("fastMode"), value: z.boolean() }),
  z.object({ name: z.literal("agent"), value: agentIdSchema.nullable() }),
  z.object({
    name: z.literal("defaultAgent"),
    value: agentIdSchema.nullable(),
  }),
  z.object({ name: z.literal("agentChoices"), value: agentChoicesSchema }),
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
  z.object({ name: z.literal("shortcuts"), value: shortcutChangesSchema }),
]);

export const pickThemeInputSchema = z.object({
  theme: z.union([lightThemeSchema, darkThemeSchema]),
});

export const preferenceDoneSchema = z.null();

export const preferenceContract = {
  get: oc.output(preferencesSchema),
  set: oc.input(setPreferenceInputSchema).output(preferenceDoneSchema),
  pickTheme: oc.input(pickThemeInputSchema).output(preferenceDoneSchema),
};

export type ThemeMode = z.infer<typeof themeModeSchema>;
export type LightTheme = z.infer<typeof lightThemeSchema>;
export type DarkTheme = z.infer<typeof darkThemeSchema>;
export type FirstLaunch = z.infer<typeof firstLaunchSchema>;
export type Model = z.infer<typeof modelSchema>;
export type Effort = z.infer<typeof effortSchema>;
export type PermissionMode = z.infer<typeof permissionModeSchema>;
export type AgentChoice = z.infer<typeof agentChoiceSchema>;
export type AgentChoices = z.infer<typeof agentChoicesSchema>;
export type ReportWriter = z.infer<typeof reportWriterSchema>;
export type ShortcutChord = z.infer<typeof shortcutChordSchema>;
export type ShortcutChanges = z.infer<typeof shortcutChangesSchema>;
export type Preferences = z.infer<typeof preferencesSchema>;
export type SetPreferenceInput = z.infer<typeof setPreferenceInputSchema>;
export type PickThemeInput = z.infer<typeof pickThemeInputSchema>;
export type PreferenceDone = z.infer<typeof preferenceDoneSchema>;
