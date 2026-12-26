import type { z } from "zod";

import type { BlobStorePort } from "~/blob-store/adapters/blob-store/blob-store.port";

export type ReadSetting = (name: string) => string | null;

type SettingsSchema = z.ZodObject<Record<string, z.ZodType<string>>>;

interface BlobStoreDefinition<Settings extends SettingsSchema> {
  kind: string;
  label: string;
  place: { setting: keyof z.output<Settings> & string; name: string };
  settings: Settings;
  open: (settings: z.output<Settings>) => Promise<BlobStorePort>;
}

export interface OpenableBlobStore {
  settings: Record<string, string>;
  open: () => Promise<BlobStorePort>;
}

export interface BlobStoreEntry {
  kind: string;
  label: string;
  place: { setting: string; name: string };
  settingNames: readonly string[];
  check: (read: ReadSetting) => OpenableBlobStore;
}

export function readingFrom(environment: Record<string, unknown>): ReadSetting {
  return (name) => {
    const value = environment[name];
    const trimmed = typeof value === "string" ? value.trim() : "";
    return trimmed === "" ? null : trimmed;
  };
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
}

export function defineBlobStore<Settings extends SettingsSchema>({
  kind,
  label,
  place,
  settings,
  open,
}: BlobStoreDefinition<Settings>): BlobStoreEntry {
  const settingNames = Object.keys(settings.shape);
  return {
    kind,
    label,
    place,
    settingNames,
    check: (read) => {
      const parsed = settings.safeParse(
        Object.fromEntries(
          settingNames.map((name) => [name, read(name) ?? undefined]),
        ),
      );
      if (!parsed.success) {
        throw new Error(
          `The settings of the blob store ${kind}, ${label}, are not right:\n${describeIssues(parsed.error)}`,
        );
      }
      return { settings: parsed.data, open: () => open(parsed.data) };
    },
  };
}
