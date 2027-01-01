import { z } from "zod";

const SEND_CHOICE_KINDS = [
  "documents",
  "costs",
  "conversations",
  "side",
  "usage",
  "frictions",
  "load",
] as const;

const deleteAfterSchema = z
  .union([z.literal(30), z.literal(90), z.literal(365)])
  .nullable();

const moveAfterSchema = z
  .union([z.literal(0), z.literal(7), z.literal(30)])
  .nullable();

const keepRulesSchema = z.strictObject({
  "run-code": deleteAfterSchema,
  "uncommitted-files": deleteAfterSchema,
  conversations: moveAfterSchema,
  "archived-documents": moveAfterSchema,
  "session-events": z.union([z.literal(30), z.literal(90)]).nullable(),
  load: z.union([z.literal(30), z.literal(90), z.literal(365)]),
  backups: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  ahead: z.enum(["none", "small", "all"]),
  documentDays: z.union([z.literal(1), z.literal(7), z.literal(30)]).nullable(),
  onArchive: z.union([z.literal(0), z.literal(7), z.literal(30)]),
});

const keep = keepRulesSchema.shape;

const scopeChoicesSchema = z.strictObject({
  keep: z.strictObject({
    "run-code": keep["run-code"].exactOptional(),
    "uncommitted-files": keep["uncommitted-files"].exactOptional(),
    conversations: keep.conversations.exactOptional(),
    "archived-documents": keep["archived-documents"].exactOptional(),
    "session-events": keep["session-events"].exactOptional(),
    load: keep.load.exactOptional(),
    backups: keep.backups.exactOptional(),
    ahead: keep.ahead.exactOptional(),
    documentDays: keep.documentDays.exactOptional(),
    onArchive: keep.onArchive.exactOptional(),
  }),
  send: z.partialRecord(z.enum(SEND_CHOICE_KINDS), z.boolean()),
});

const customRuleSchema = z.strictObject({
  id: z.uuid(),
  pattern: z.string().min(1).max(200),
  scope: z.union([z.enum(["all", "personal"]), z.uuid()]),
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

const storageExceptionSchema = z.strictObject({
  subject: z.strictObject({
    type: z.enum(["member", "repository"]),
    id: z.string().min(1),
    name: z.string(),
  }),
  act: z.enum(["always-keep", "never-ahead"]),
});

const pinnedItemSchema = z.strictObject({
  kind: z.string().min(1),
  id: z.string().min(1),
});

export const deviceStorageChoicesSchema = z.strictObject({
  maxBytes: z.number().int().positive().nullable(),
  atLimit: z.enum(["make-room", "stop"]),
  removeAgentFiles: z.boolean(),
  loadOnHover: z.boolean(),
  defaults: scopeChoicesSchema,
  personal: scopeChoicesSchema,
  organisations: z.record(z.uuid(), scopeChoicesSchema),
  exceptions: z.array(storageExceptionSchema),
  customRules: z.array(customRuleSchema),
  pinned: z.array(pinnedItemSchema),
});

export type KeepRules = z.infer<typeof keepRulesSchema>;

export type ScopeChoices = z.infer<typeof scopeChoicesSchema>;

export type CustomRule = z.infer<typeof customRuleSchema>;

export type StorageException = z.infer<typeof storageExceptionSchema>;

export type PinnedItem = z.infer<typeof pinnedItemSchema>;

export type DeviceStorageChoices = z.infer<typeof deviceStorageChoicesSchema>;

export const DEVICE_STORAGE_CHOICES_DEFAULTS: DeviceStorageChoices = {
  maxBytes: null,
  atLimit: "make-room",
  removeAgentFiles: false,
  loadOnHover: true,
  defaults: { keep: {}, send: {} },
  personal: { keep: {}, send: {} },
  organisations: {},
  exceptions: [],
  customRules: [],
  pinned: [],
};

export const KEEP_RULES_DEFAULTS: KeepRules = {
  "run-code": null,
  "uncommitted-files": null,
  conversations: null,
  "archived-documents": null,
  "session-events": null,
  load: 90,
  backups: 3,
  ahead: "small",
  documentDays: 7,
  onArchive: 0,
};
