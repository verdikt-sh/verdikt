import { join } from "node:path";

import type { InstalledClaudePlugin } from "@repo/core/modules/skill/domain/skill/skill.types";
import { z } from "zod";

const PLUGINS_FOLDER = "plugins";
const KEY_SEPARATOR = "@";

const INSTALLED_PLUGINS_FILE = join(PLUGINS_FOLDER, "installed_plugins.json");
const PLUGIN_MANIFEST_FILE = join(".claude-plugin", "plugin.json");
const PLUGIN_SKILLS_FOLDER = "skills";
const PROJECT_SETTINGS_FILE = join(".claude", "settings.json");

const recordSchema = z.record(z.string(), z.unknown());

const installedPluginsSchema = z.object({ plugins: recordSchema });

const installSchema = z.object({ installPath: z.string().min(1) });

const manifestSchema = z.object({ name: z.string().trim().min(1) });

const projectSettingsSchema = z.object({ enabledPlugins: recordSchema });

export interface PluginFilesReader {
  read(path: string): Promise<string | null>;
  folders(path: string): Promise<string[]>;
}

interface InstalledEntry {
  key: string;
  entry: string;
  installPath: string;
}

function parsed<T>(schema: z.ZodType<T>, text: string | null): T | null {
  if (text === null) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}

function installPathsOf(installs: unknown): Set<string> {
  const paths = new Set<string>();
  for (const install of Array.isArray(installs) ? installs : []) {
    const read = installSchema.safeParse(install);
    if (read.success) {
      paths.add(read.data.installPath);
    }
  }
  return paths;
}

function installedEntriesOf(text: string | null): InstalledEntry[] {
  const installed = parsed(installedPluginsSchema, text);
  return Object.entries(installed?.plugins ?? {}).flatMap(([key, installs]) => {
    const separator = key.lastIndexOf(KEY_SEPARATOR);
    const entry = separator === -1 ? key : key.slice(0, separator);
    return [...installPathsOf(installs)].map((installPath) => ({
      key,
      entry,
      installPath,
    }));
  });
}

function manifestNameOf(text: string | null): string | null {
  return parsed(manifestSchema, text)?.name ?? null;
}

function enabledPluginsOf(text: string | null): Set<string> {
  const settings = parsed(projectSettingsSchema, text);
  return new Set(
    Object.entries(settings?.enabledPlugins ?? {})
      .filter(([, on]) => on === true)
      .map(([key]) => key),
  );
}

export async function installedPluginsIn(
  configFolder: string,
  reader: PluginFilesReader,
): Promise<InstalledClaudePlugin[]> {
  const installed = await reader.read(
    join(configFolder, INSTALLED_PLUGINS_FILE),
  );
  return Promise.all(
    installedEntriesOf(installed).map(async ({ key, entry, installPath }) => {
      const [manifest, skills] = await Promise.all([
        reader.read(join(installPath, PLUGIN_MANIFEST_FILE)),
        reader.folders(join(installPath, PLUGIN_SKILLS_FOLDER)),
      ]);
      return {
        key,
        name: manifestNameOf(manifest) ?? entry,
        skills,
      };
    }),
  );
}

export async function enabledPluginsIn(
  repoRoot: string,
  reader: PluginFilesReader,
): Promise<Set<string>> {
  return enabledPluginsOf(
    await reader.read(join(repoRoot, PROJECT_SETTINGS_FILE)),
  );
}
