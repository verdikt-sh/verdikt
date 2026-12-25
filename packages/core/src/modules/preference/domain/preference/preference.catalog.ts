import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

export const THEMES = ["system", "light", "dark"] as const;

const themeSchema = z.enum(THEMES);

export type Theme = z.infer<typeof themeSchema>;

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

const effortSchema = z.enum(["low", "medium", "high", "xhigh", "max"]);

export type Effort = z.infer<typeof effortSchema>;

const permissionModeSchema = z.enum([
  "own",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
]);

export type PermissionMode = z.infer<typeof permissionModeSchema>;

const reportWriterSchema = z.enum(["claude", "as-is"]);

export type ReportWriter = z.infer<typeof reportWriterSchema>;

const loadSharingSchema = z
  .strictObject({
    organisationId: z.uuid(),
    memberId: z.uuid(),
    since: z.iso.datetime(),
  })
  .nullable();

export type LoadSharing = z.infer<typeof loadSharingSchema>;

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

export interface PreferenceValues {
  theme: Theme;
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
  notifyReplyFinished: boolean;
  notifyNeedsYou: boolean;
  notifyFlows: boolean;
  notifyComments: boolean;
  notifyStorage: boolean;
  notificationSound: boolean;
  reportWriter: ReportWriter;
  reportPostsWithGh: boolean;
  reportAttachesActions: boolean;
  loadSharing: LoadSharing;
  shortcuts: ShortcutChanges;
}

export type PreferenceName = keyof PreferenceValues;

export class PreferenceDefinition<Value> {
  private readonly codec: VersionedJson<Value>;

  public constructor(
    private readonly schema: z.ZodType<Value>,
    public readonly defaultValue: Value,
  ) {
    this.codec = versionedJson(schema);
  }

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
  theme: new PreferenceDefinition(themeSchema, "system"),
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
  notifyReplyFinished: new PreferenceDefinition(z.boolean(), true),
  notifyNeedsYou: new PreferenceDefinition(z.boolean(), true),
  notifyFlows: new PreferenceDefinition(z.boolean(), true),
  notifyComments: new PreferenceDefinition(z.boolean(), true),
  notifyStorage: new PreferenceDefinition(z.boolean(), true),
  notificationSound: new PreferenceDefinition(z.boolean(), true),
  reportWriter: new PreferenceDefinition(reportWriterSchema, "claude"),
  reportPostsWithGh: new PreferenceDefinition(z.boolean(), true),
  reportAttachesActions: new PreferenceDefinition(z.boolean(), true),
  loadSharing: new PreferenceDefinition(loadSharingSchema, null),
  shortcuts: new PreferenceDefinition(shortcutChangesSchema, {}),
};

export const PREFERENCE_NAMES: readonly PreferenceName[] =
  Object.keys(PREFERENCE_CATALOG).filter(isPreferenceName);

export function isPreferenceName(name: string): name is PreferenceName {
  return Object.hasOwn(PREFERENCE_CATALOG, name);
}
