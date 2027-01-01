import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  deviceKindSchema,
  storageScopeSchema,
  storedItemRefSchema,
  storedItemRefsSchema,
  keepRulesSchema,
  keepRuleNameSchema,
  chosenKeepRulesSchema,
  storageAtLimitSchema,
  newCustomRuleSchema,
  customRuleSchema,
  storageExceptionSchema,
  storageChoicesChangeSchema,
} from "./preference.contract.js";
import {
  organisationIdSchema,
  organisationInputSchema,
  sendKindSchema,
  sendRuleSchema,
} from "./server.contract.js";

export const storageBytesSchema = z.number().int().nonnegative();
export const storageCountSchema = z.number().int().nonnegative();

export const deviceFamilySchema = z.enum([
  "tasks",
  "members",
  "history",
  "app",
]);

export const storedSizeSchema = z.strictObject({
  bytes: storageBytesSchema,
  count: storageCountSchema,
});

export const notBackReasonSchema = z.enum([
  "gone",
  "damaged",
  "open",
  "outdated",
  "unreachable",
  "signed-out",
  "failed",
]);

export const broughtBackSchema = storedSizeSchema.extend({
  missing: z.array(z.string()),
  stayed: z.array(
    z.strictObject({ ref: storedItemRefSchema, reason: notBackReasonSchema }),
  ),
});

export const storageDoneSchema = z.null();

export const deviceKindOverviewSchema = z.strictObject({
  kind: deviceKindSchema,
  family: deviceFamilySchema,
  size: storedSizeSchema
    .extend({
      byScope: z.array(storedSizeSchema.extend({ scope: storageScopeSchema })),
    })
    .nullable(),
  measuredAt: z.iso.datetime().nullable(),
  isUnread: z.boolean(),
  canRemove: z.boolean(),
});

export const deviceStorageOverviewSchema = z.strictObject({
  kinds: z.array(deviceKindOverviewSchema),
  agents: z.array(
    z.strictObject({
      agent: z.string(),
      path: z.string().nullable(),
      bytes: storageBytesSchema.nullable(),
      measuredAt: z.iso.datetime().nullable(),
      isUnread: z.boolean(),
    }),
  ),
  totalBytes: storageBytesSchema,
  isMeasuring: z.boolean(),
  isLimitReached: z.boolean(),
  isLimitStuck: z.boolean(),
});

export const storedWhereSchema = z.enum(["device", "both", "server"]);

export const storedPlaceSchema = z.enum(["here", "device", "both", "server"]);

export const storedItemSchema = z.strictObject({
  kind: deviceKindSchema,
  id: z.string(),
  name: z.string(),
  bytes: storageBytesSchema,
  taskId: z.string().nullable(),
  taskTitle: z.string().nullable(),
  person: z.string().nullable(),
  repository: z.string().nullable(),
  organisationId: z.string().nullable(),
  isPersonal: z.boolean(),
  archivedAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
  where: storedWhereSchema,
  comesBack: z.enum(["server", "rebuilt", "no"]),
  isKept: z.boolean(),
  pins: z.array(storedItemRefSchema),
  isHeldOpen: z.boolean(),
  leavesAt: z.iso.datetime().nullable(),
});

export const storedItemsInputSchema = z.strictObject({
  kinds: z.array(deviceKindSchema),
  scope: storageScopeSchema,
  where: storedPlaceSchema.nullable(),
  search: z.string().max(200),
  searchKinds: z.array(deviceKindSchema),
  sort: z.enum(["size", "name", "archived", "used"]),
  groupBy: z.enum([
    "none",
    "kind",
    "task",
    "person",
    "repository",
    "organisation",
  ]),
  cursor: z
    .string()
    .regex(/^\d+:\d+$/u)
    .nullable(),
  limit: z.number().int().min(1).max(500),
});

export const storedItemsPageSchema = z.strictObject({
  items: z.array(storedItemSchema),
  groups: z.array(
    z.strictObject({
      key: z.string(),
      name: z.string().nullable(),
      bytes: storageBytesSchema,
      count: storageCountSchema,
    }),
  ),
  total: storedSizeSchema,
  unread: z.array(deviceKindSchema),
  next: z.string().nullable(),
});

export const storedItemsRefsInputSchema = z.strictObject({
  items: storedItemRefsSchema,
});

export const serverKeepsSchema = z.strictObject({
  kind: z.enum(["conversations", "documents"]),
  isKept: z.boolean(),
  days: storageCountSchema.nullable(),
  daysAfterArchive: storageCountSchema.nullable(),
  maxBytes: storageBytesSchema.nullable(),
  hasTotalLimit: z.boolean(),
  whenFull: z.enum(["delete", "stop"]),
  startsAt: z.iso.datetime().nullable(),
});

export const scopeSettingsSchema = z.strictObject({
  scope: storageScopeSchema,
  chosenKeep: z.array(keepRuleNameSchema),
  chosenSend: z.array(
    z.strictObject({ kind: sendKindSchema, sends: z.boolean() }),
  ),
  keep: keepRulesSchema,
  sends: z.array(
    z.strictObject({
      kind: sendKindSchema,
      sends: z.boolean(),
      rule: sendRuleSchema,
      decidedBy: z.enum([
        "personal",
        "rule",
        "own",
        "default",
        "needs",
        "unreadable",
      ]),
      isFull: z.boolean(),
    }),
  ),
  serverKeeps: z.array(serverKeepsSchema).nullable(),
  isServerKeepsUnread: z.boolean(),
});

export const deviceStorageChoicesSchema = z.strictObject({
  isReadable: z.boolean(),
  maxBytes: z.number().int().positive().nullable(),
  atLimit: storageAtLimitSchema,
  removeAgentFiles: z.boolean(),
  loadOnHover: z.boolean(),
  exceptions: z.array(storageExceptionSchema),
  customRules: z.array(customRuleSchema),
  pinned: z.array(z.strictObject({ kind: z.string(), id: z.string() })),
  scopes: z.array(scopeSettingsSchema),
});

export const changeStorageChoicesInputSchema = z.strictObject({
  change: storageChoicesChangeSchema,
});

export const previewKeepRuleInputSchema = z.strictObject({
  scope: storageScopeSchema,
  keep: chosenKeepRulesSchema,
  inherit: z.array(keepRuleNameSchema).optional(),
});

export const moveReasonSchema = z.enum([
  "open",
  "personal",
  "agent-cannot-continue",
  "sending-off",
  "rest-off",
  "unreachable",
  "not-kept-by-server",
  "about-to-be-deleted",
  "not-sent",
  "too-large",
  "rest-not-sent",
  "copy-differs",
  "secret-forgotten",
  "changed",
  "cannot-set-aside",
  "no-longer-asked",
]);

export const keepRulePreviewSchema = z.strictObject({
  bytes: storageBytesSchema,
  count: storageCountSchema,
  waits: z.boolean(),
  leavesAt: z.iso.datetime().nullable(),
  items: z.array(storedItemSchema),
  stays: z
    .array(storedSizeSchema.extend({ reason: moveReasonSchema }))
    .nullable(),
  hidesSecrets: z.boolean(),
});

export const customRulePreviewSchema = z.strictObject({
  pattern: z.string(),
  scope: z.string(),
  bytes: storageBytesSchema,
  count: storageCountSchema,
  matches: z.array(
    z.strictObject({
      path: z.string(),
      taskId: z.string().nullable(),
      taskTitle: z.string().nullable(),
      bytes: storageBytesSchema,
      isInUse: z.boolean(),
      leavesAt: z.iso.datetime().nullable(),
    }),
  ),
  notIgnored: storageCountSchema,
});

export const previewCustomRulesInputSchema = z.strictObject({
  rules: z.array(newCustomRuleSchema),
});

export const customRulePreviewsSchema = z.strictObject({
  previews: z.array(customRulePreviewSchema),
});

export const pendingRemovalsSchema = z.strictObject({
  removals: z.array(
    z.strictObject({
      id: z.string(),
      kind: deviceKindSchema,
      scope: storageScopeSchema,
      bytes: storageBytesSchema,
      count: storageCountSchema,
      askedAt: z.iso.datetime(),
      leavesAt: z.iso.datetime(),
      runningLeftMs: z.number().positive().nullable(),
    }),
  ),
});

export const undoRemovalInputSchema = z.strictObject({
  removalId: z.string().min(1),
});

export const freeUpGroupSchema = z.enum([
  "custom-rules",
  "backups",
  "caches",
  "member-documents",
]);

export const freeUpGroupsSchema = z.strictObject({
  groups: z.array(storedSizeSchema.extend({ id: freeUpGroupSchema })),
});

export const freeUpInputSchema = z.strictObject({
  groups: z.array(freeUpGroupSchema).min(1),
});

export const moveStatusesSchema = z.strictObject({
  moves: z.array(
    z.strictObject({
      kind: z.enum(["conversations", "archived-documents"]),
      id: z.string(),
      name: z.string(),
      bytes: storageBytesSchema,
      taskId: z.string().nullable(),
      taskTitle: z.string().nullable(),
      organisationId: z.string().nullable(),
      state: z.enum(["stays", "waits", "moved"]),
      reason: moveReasonSchema.nullable(),
      leavesAt: z.iso.datetime().nullable(),
    }),
  ),
});

export const onlyOnServerInputSchema = z.object({
  orgId: organisationIdSchema.nullable(),
  taskId: z.uuid().nullable(),
});

export const deviceStorageChangeSchema = z.strictObject({
  versions: z.strictObject({
    overview: storageCountSchema,
    items: storageCountSchema,
    choices: storageCountSchema,
    rules: storageCountSchema,
    removals: storageCountSchema,
    moves: storageCountSchema,
  }),
  next: storageCountSchema,
});

export const watchDeviceStorageInputSchema = z.strictObject({
  after: storageCountSchema,
});

export const organisationSendRulesSchema = z.strictObject({
  rules: z.array(
    z.strictObject({
      kind: sendKindSchema,
      rule: sendRuleSchema,
      canRequire: z.boolean(),
      isFull: z.boolean(),
      held: z
        .strictObject({
          count: storageCountSchema,
          bytes: storageCountSchema.nullable(),
        })
        .nullable(),
    }),
  ),
  revision: storageCountSchema.nullable(),
  isOffered: z.boolean(),
});

export const setSendRuleInputSchema = z.strictObject({
  orgId: organisationIdSchema,
  kind: sendKindSchema,
  rule: sendRuleSchema,
  revision: storageCountSchema,
});

export const sendRuleSetSchema = z.strictObject({
  revision: storageCountSchema,
});

export const sendCoverageSchema = z.strictObject({
  members: z.array(
    z.strictObject({
      memberId: z.string(),
      name: z.string().nullable(),
      kinds: z.array(
        z.strictObject({
          kind: z.string(),
          coverage: z.enum(["sends", "does-not", "not-known"]),
        }),
      ),
    }),
  ),
});

export const deviceStorageContract = {
  overview: oc.output(deviceStorageOverviewSchema),
  measure: oc.output(storageDoneSchema),
  items: oc.input(storedItemsInputSchema).output(storedItemsPageSchema),
  choices: oc.output(deviceStorageChoicesSchema),
  changeChoices: oc
    .input(changeStorageChoicesInputSchema)
    .output(storageDoneSchema),
  previewRule: oc
    .input(previewKeepRuleInputSchema)
    .output(keepRulePreviewSchema),
  previewCustomRules: oc
    .input(previewCustomRulesInputSchema)
    .output(customRulePreviewsSchema),
  pendingRemovals: oc.output(pendingRemovalsSchema),
  undoRemoval: oc.input(undoRemovalInputSchema).output(storageDoneSchema),
  freeUpGroups: oc.output(freeUpGroupsSchema),
  freeUp: oc.input(freeUpInputSchema).output(storedSizeSchema),
  removeItems: oc.input(storedItemsRefsInputSchema).output(storedSizeSchema),
  bringBack: oc.input(storedItemsRefsInputSchema).output(broughtBackSchema),
  moves: oc.output(moveStatusesSchema),
  onlyOnServer: oc.input(onlyOnServerInputSchema).output(moveStatusesSchema),
  clearCaches: oc.output(storedSizeSchema),
  watchChanges: oc
    .input(watchDeviceStorageInputSchema)
    .output(eventIterator(deviceStorageChangeSchema)),
  sendRules: oc
    .input(organisationInputSchema)
    .output(organisationSendRulesSchema),
  setSendRule: oc.input(setSendRuleInputSchema).output(sendRuleSetSchema),
  sendCoverage: oc.input(organisationInputSchema).output(sendCoverageSchema),
};

export type DeviceFamily = z.infer<typeof deviceFamilySchema>;

export type OnlyOnServerInput = z.infer<typeof onlyOnServerInputSchema>;

export type StorageDone = z.infer<typeof storageDoneSchema>;

export type StoredSize = z.infer<typeof storedSizeSchema>;

export type BroughtBack = z.infer<typeof broughtBackSchema>;
export type NotBackReason = z.infer<typeof notBackReasonSchema>;

export type DeviceKindOverview = z.infer<typeof deviceKindOverviewSchema>;

export type DeviceStorageOverview = z.infer<typeof deviceStorageOverviewSchema>;

export type StoredPlace = z.infer<typeof storedPlaceSchema>;

export type StoredItem = z.infer<typeof storedItemSchema>;

export type StoredItemsInput = z.infer<typeof storedItemsInputSchema>;

export type StoredItemsPage = z.infer<typeof storedItemsPageSchema>;

export type StoredItemsRefsInput = z.infer<typeof storedItemsRefsInputSchema>;

export type ServerKeeps = z.infer<typeof serverKeepsSchema>;

export type ScopeSettings = z.infer<typeof scopeSettingsSchema>;

export type DeviceStorageChoices = z.infer<typeof deviceStorageChoicesSchema>;

export type ChangeStorageChoicesInput = z.infer<
  typeof changeStorageChoicesInputSchema
>;

export type PreviewKeepRuleInput = z.infer<typeof previewKeepRuleInputSchema>;

export type KeepRulePreview = z.infer<typeof keepRulePreviewSchema>;

export type PreviewCustomRulesInput = z.infer<
  typeof previewCustomRulesInputSchema
>;

export type CustomRulePreviews = z.infer<typeof customRulePreviewsSchema>;

export type CustomRulePreview = z.infer<typeof customRulePreviewSchema>;

export type PendingRemovals = z.infer<typeof pendingRemovalsSchema>;

export type UndoRemovalInput = z.infer<typeof undoRemovalInputSchema>;

export type FreeUpGroup = z.infer<typeof freeUpGroupSchema>;

export type FreeUpGroups = z.infer<typeof freeUpGroupsSchema>;

export type FreeUpInput = z.infer<typeof freeUpInputSchema>;

export type MoveReason = z.infer<typeof moveReasonSchema>;

export type MoveStatuses = z.infer<typeof moveStatusesSchema>;

export type DeviceStorageChange = z.infer<typeof deviceStorageChangeSchema>;

export type OrganisationSendRules = z.infer<typeof organisationSendRulesSchema>;

export type SendRuleSet = z.infer<typeof sendRuleSetSchema>;

export type SetSendRuleInput = z.infer<typeof setSendRuleInputSchema>;

export type SendCoverage = z.infer<typeof sendCoverageSchema>;
