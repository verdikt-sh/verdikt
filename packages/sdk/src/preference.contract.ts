import { oc } from "@orpc/contract";
import { z } from "zod";

import { organisationIdSchema, sendKindSchema } from "./server.contract.js";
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
  notificationSound: z.boolean(),
  keepAwake: z.boolean(),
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
  z.object({ name: z.literal("notificationSound"), value: z.boolean() }),
  z.object({ name: z.literal("keepAwake"), value: z.boolean() }),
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

export const deviceKindSchema = z.enum([
  "ignored-files",
  "worktrees",
  "run-code",
  "conversations",
  "archived-documents",
  "uncommitted-files",
  "member-documents",
  "member-rows",
  "session-events",
  "scripts",
  "costs",
  "load",
  "usage",
  "backups",
  "caches",
  "database",
  "accounts",
  "logs",
]);

export const storageScopeSchema = z.union([
  z.enum(["default", "personal"]),
  organisationIdSchema,
]);

export const storedItemRefSchema = z.strictObject({
  kind: deviceKindSchema,
  id: z.string().min(1),
});

export const storageDeleteAfterSchema = z
  .union([z.literal(30), z.literal(90), z.literal(365)])
  .nullable();

export const storageMoveAfterSchema = z
  .union([z.literal(0), z.literal(7), z.literal(30)])
  .nullable();

export const sessionEventsKeptSchema = z
  .union([z.literal(30), z.literal(90)])
  .nullable();

export const loadKeptSchema = z.union([
  z.literal(30),
  z.literal(90),
  z.literal(365),
]);

export const backupsKeptSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

export const documentsAheadSchema = z.enum(["none", "small", "all"]);

export const documentDaysSchema = z
  .union([z.literal(1), z.literal(7), z.literal(30)])
  .nullable();

export const onArchiveDaysSchema = z.union([
  z.literal(0),
  z.literal(7),
  z.literal(30),
]);

export const keepRulesSchema = z.strictObject({
  "run-code": storageDeleteAfterSchema,
  "uncommitted-files": storageDeleteAfterSchema,
  conversations: storageMoveAfterSchema,
  "archived-documents": storageMoveAfterSchema,
  "session-events": sessionEventsKeptSchema,
  load: loadKeptSchema,
  backups: backupsKeptSchema,
  ahead: documentsAheadSchema,
  documentDays: documentDaysSchema,
  onArchive: onArchiveDaysSchema,
});

export const keepRuleNameSchema = keepRulesSchema.keyof();

export const chosenKeepRulesSchema = z.strictObject({
  "run-code": storageDeleteAfterSchema.exactOptional(),
  "uncommitted-files": storageDeleteAfterSchema.exactOptional(),
  conversations: storageMoveAfterSchema.exactOptional(),
  "archived-documents": storageMoveAfterSchema.exactOptional(),
  "session-events": sessionEventsKeptSchema.exactOptional(),
  load: loadKeptSchema.exactOptional(),
  backups: backupsKeptSchema.exactOptional(),
  ahead: documentsAheadSchema.exactOptional(),
  documentDays: documentDaysSchema.exactOptional(),
  onArchive: onArchiveDaysSchema.exactOptional(),
});

export const chosenSendsSchema = z.partialRecord(sendKindSchema, z.boolean());

export const storageAtLimitSchema = z.enum(["make-room", "stop"]);

export const newCustomRuleSchema = z.strictObject({
  pattern: z.string().max(200),
  scope: z.union([z.enum(["all", "personal"]), organisationIdSchema]),
  action: z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("remove"),
      unusedDays: z.union([
        z.literal(1),
        z.literal(7),
        z.literal(30),
        z.literal(90),
      ]),
    }),
    z.strictObject({ type: z.literal("never-send") }),
  ]),
});

export const customRuleSchema = newCustomRuleSchema.extend({ id: z.uuid() });

export const storageExceptionSubjectSchema = z.strictObject({
  type: z.enum(["member", "repository"]),
  id: z.string().min(1),
});

export const storageExceptionSchema = z.strictObject({
  subject: storageExceptionSubjectSchema.extend({ name: z.string() }),
  act: z.enum(["always-keep", "never-ahead"]),
});

export const storedItemRefsSchema = z
  .array(storedItemRefSchema)
  .min(1)
  .max(1000);

export const storageChoicesChangeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("choose"),
    scope: storageScopeSchema,
    keep: chosenKeepRulesSchema,
    send: chosenSendsSchema,
  }),
  z.strictObject({
    type: z.literal("inherit"),
    scope: storageScopeSchema,
    keep: z.array(keepRuleNameSchema),
    send: z.array(sendKindSchema),
  }),
  z.strictObject({ type: z.literal("reset"), scope: storageScopeSchema }),
  z.strictObject({
    type: z.literal("device"),
    settings: z.strictObject({
      maxBytes: z.number().int().positive().nullable().exactOptional(),
      atLimit: storageAtLimitSchema.exactOptional(),
      removeAgentFiles: z.boolean().exactOptional(),
      loadOnHover: z.boolean().exactOptional(),
    }),
  }),
  z.strictObject({
    type: z.literal("except"),
    exception: storageExceptionSchema,
  }),
  z.strictObject({
    type: z.literal("unexcept"),
    subject: storageExceptionSubjectSchema,
  }),
  z.strictObject({ type: z.literal("pin"), items: storedItemRefsSchema }),
  z.strictObject({ type: z.literal("unpin"), items: storedItemRefsSchema }),
  z.strictObject({
    type: z.literal("save-rule"),
    rule: newCustomRuleSchema.extend({ id: z.uuid().nullable() }),
  }),
  z.strictObject({ type: z.literal("remove-rule"), id: z.uuid() }),
]);

export type DeviceKind = z.infer<typeof deviceKindSchema>;

export type StorageScope = z.infer<typeof storageScopeSchema>;

export type StoredItemRef = z.infer<typeof storedItemRefSchema>;

export type KeepRules = z.infer<typeof keepRulesSchema>;

export type KeepRuleName = z.infer<typeof keepRuleNameSchema>;

export type CustomRule = z.infer<typeof customRuleSchema>;

export type StorageException = z.infer<typeof storageExceptionSchema>;

export type StorageChoicesChange = z.infer<typeof storageChoicesChangeSchema>;
