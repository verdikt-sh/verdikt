import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import {
  DARK_THEMES,
  LIGHT_THEMES,
} from "@repo/core/libs/themes/theme-ids.gen";
import { keepsOwnPreferences } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import {
  DEVICE_STORAGE_CHOICES_DEFAULTS,
  type DeviceStorageChoices,
  deviceStorageChoicesSchema,
} from "@repo/core/modules/preference/domain/preference/device-storage-choices.catalog";
import { z } from "zod";

const themeModeSchema = z.enum(["system", "light", "dark"]);

export type ThemeMode = z.infer<typeof themeModeSchema>;

const lightThemeSchema = z.enum(LIGHT_THEMES);

export type LightTheme = z.infer<typeof lightThemeSchema>;

const darkThemeSchema = z.enum(DARK_THEMES);

export type DarkTheme = z.infer<typeof darkThemeSchema>;

export type ThemeName = LightTheme | DarkTheme;

export function isDarkTheme(theme: ThemeName): theme is DarkTheme {
  return DARK_THEMES.some((dark) => dark === theme);
}

const storedOpenInSchema = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("app"),
      id: z.string().min(1),
      hidden: z.boolean(),
    }),
    z.strictObject({
      kind: z.literal("command"),
      id: z.string().min(1),
      name: z.string().min(1),
      command: z.string().min(1),
    }),
  ]),
);

export type StoredOpenIn = z.infer<typeof storedOpenInSchema>;

const firstLaunchSchema = z.enum(["pending", "done"]);

export type FirstLaunch = z.infer<typeof firstLaunchSchema>;

const localIdentitySchema = z
  .strictObject({ orgId: z.uuid(), owner: z.uuid() })
  .nullable();

export type LocalIdentity = z.infer<typeof localIdentitySchema>;

export type WriteIdentity = NonNullable<LocalIdentity>;

const organisationIdentitiesSchema = z.record(
  z.uuid(),
  z.strictObject({ orgId: z.uuid(), owner: z.uuid() }),
);

export type OrganisationIdentities = z.infer<
  typeof organisationIdentitiesSchema
>;

const currentOrganisationSchema = z.uuid().nullable();

const lastRepoSchema = z.uuid().nullable();

const modelSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][\w.:@/[\]-]*$/u);

export type Model = z.infer<typeof modelSchema>;

const effortSchema = z.enum([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent",
]);

export type Effort = z.infer<typeof effortSchema>;

const permissionModeSchema = z.enum([
  "own",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
]);

export type PermissionMode = z.infer<typeof permissionModeSchema>;

const AGENT_ID_MAX_LENGTH = 64;

const agentIdSchema = z
  .string()
  .max(AGENT_ID_MAX_LENGTH)
  .regex(/^[a-z][a-z0-9-]*$/u);

const agentChoicesSchema = z
  .record(
    agentIdSchema,
    z.strictObject({
      model: modelSchema,
      effort: effortSchema.catch("high").nullable(),
      permissionMode: permissionModeSchema,
      fastMode: z.boolean(),
    }),
  )
  .refine((choices) => !Object.keys(choices).some(keepsOwnPreferences));

export type AgentChoices = z.infer<typeof agentChoicesSchema>;

const reportWriterSchema = z.enum(["agent", "as-is"]);

const REPORT_WRITER_JSON = versionedJson(
  z.enum(["claude", "as-is"]),
).nextVersion(reportWriterSchema, (writer) =>
  writer === "claude" ? "agent" : writer,
);

export type ReportWriter = z.infer<typeof reportWriterSchema>;

const serverUpdatesSchema = z.record(
  z.uuid(),
  z.strictObject({
    from: z.string().min(1).max(64),
    to: z.string().min(1).max(64),
    startedAt: z.iso.datetime(),
  }),
);

export type ServerUpdates = z.infer<typeof serverUpdatesSchema>;

const signedOutOrganisationsSchema = z.record(
  z.uuid(),
  z.strictObject({ name: z.string(), origin: z.url() }),
);

export type SignedOutOrganisations = z.infer<
  typeof signedOutOrganisationsSchema
>;

const shortcutChordSchema = z.strictObject({
  key: z.string().min(1).max(32),
  code: z.string().min(1).max(32),
  match: z.enum(["key", "code"]),
  meta: z.boolean(),
  alt: z.boolean(),
  shift: z.boolean(),
  ctrl: z.boolean(),
});

const shortcutChangesSchema = z.partialRecord(
  z.enum(["darwin", "linux"]),
  z.record(z.string().min(1).max(64), z.array(shortcutChordSchema).max(4)),
);

export type ShortcutChanges = z.infer<typeof shortcutChangesSchema>;

const deviceNotificationsSchema = z.record(
  z.string().min(1).max(64),
  z.boolean(),
);

export type DeviceNotifications = z.infer<typeof deviceNotificationsSchema>;

export interface PreferenceValues {
  theme: ThemeMode;
  lightTheme: LightTheme;
  darkTheme: DarkTheme;
  openIn: StoredOpenIn;
  firstLaunch: FirstLaunch;
  localIdentity: LocalIdentity;
  organisationIdentities: OrganisationIdentities;
  currentOrganisation: string | null;
  lastRepo: string | null;
  model: Model;
  effort: Effort;
  permissionMode: PermissionMode;
  fastMode: boolean;
  agent: string | null;
  defaultAgent: string | null;
  agentChoices: AgentChoices;
  deviceNotifications: DeviceNotifications;
  notificationSound: boolean;
  keepAwake: boolean;
  reportWriter: ReportWriter;
  reportPostsWithGh: boolean;
  reportAttachesActions: boolean;
  shortcuts: ShortcutChanges;
  serverUpdates: ServerUpdates;
  signedOutOrganisations: SignedOutOrganisations;
  deviceStorage: DeviceStorageChoices;
}

export type PreferenceName = keyof PreferenceValues;

export class PreferenceDefinition<Value> {
  public constructor(
    private readonly schema: z.ZodType<Value>,
    public readonly defaultValue: Value,
    private readonly codec: VersionedJson<Value> = versionedJson(schema),
  ) {}

  public read(value: unknown): Value {
    return this.schema.parse(value);
  }

  public encode(value: unknown): string {
    return this.codec.stringify(this.read(value));
  }

  public decode(stored: string): Value {
    return this.codec.parse(stored);
  }

  public isDefault(value: unknown): boolean {
    return this.encode(value) === this.encode(this.defaultValue);
  }
}

type PreferenceCatalog = {
  readonly [Name in PreferenceName]: PreferenceDefinition<
    PreferenceValues[Name]
  >;
};

export const PREFERENCE_CATALOG: PreferenceCatalog = {
  theme: new PreferenceDefinition(themeModeSchema, "system"),
  lightTheme: new PreferenceDefinition(lightThemeSchema, "light"),
  darkTheme: new PreferenceDefinition(darkThemeSchema, "dark"),
  openIn: new PreferenceDefinition(storedOpenInSchema, []),
  firstLaunch: new PreferenceDefinition(firstLaunchSchema, "pending"),
  localIdentity: new PreferenceDefinition(localIdentitySchema, null),
  organisationIdentities: new PreferenceDefinition(
    organisationIdentitiesSchema,
    {},
  ),
  currentOrganisation: new PreferenceDefinition(
    currentOrganisationSchema,
    null,
  ),
  lastRepo: new PreferenceDefinition(lastRepoSchema, null),
  model: new PreferenceDefinition(modelSchema, "opus"),
  effort: new PreferenceDefinition(effortSchema, "high"),
  permissionMode: new PreferenceDefinition(permissionModeSchema, "own"),
  fastMode: new PreferenceDefinition(z.boolean(), false),
  agent: new PreferenceDefinition(agentIdSchema.nullable(), null),
  defaultAgent: new PreferenceDefinition(agentIdSchema.nullable(), null),
  agentChoices: new PreferenceDefinition(agentChoicesSchema, {}),
  deviceNotifications: new PreferenceDefinition(deviceNotificationsSchema, {}),
  notificationSound: new PreferenceDefinition(z.boolean(), true),
  keepAwake: new PreferenceDefinition(z.boolean(), false),
  reportWriter: new PreferenceDefinition(
    reportWriterSchema,
    "agent",
    REPORT_WRITER_JSON,
  ),
  reportPostsWithGh: new PreferenceDefinition(z.boolean(), true),
  reportAttachesActions: new PreferenceDefinition(z.boolean(), true),
  shortcuts: new PreferenceDefinition(shortcutChangesSchema, {}),
  serverUpdates: new PreferenceDefinition(serverUpdatesSchema, {}),
  signedOutOrganisations: new PreferenceDefinition(
    signedOutOrganisationsSchema,
    {},
  ),
  deviceStorage: new PreferenceDefinition(
    deviceStorageChoicesSchema,
    DEVICE_STORAGE_CHOICES_DEFAULTS,
  ),
};

export const PREFERENCE_NAMES: readonly PreferenceName[] =
  Object.keys(PREFERENCE_CATALOG).filter(isPreferenceName);

export function isPreferenceName(name: string): name is PreferenceName {
  return Object.hasOwn(PREFERENCE_CATALOG, name);
}
