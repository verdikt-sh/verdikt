import { join } from "node:path";

import type { InstalledClaudePlugin } from "@repo/core/modules/skill/domain/skill/skill.types";
import { z } from "zod";

const PLUGINS_FOLDER = "plugins";
const KEY_SEPARATOR = "@";

const KNOWN_MARKETPLACES_FILE = join(PLUGINS_FOLDER, "known_marketplaces.json");
const INSTALLED_PLUGINS_FILE = join(PLUGINS_FOLDER, "installed_plugins.json");
const PLUGIN_MANIFEST_FILE = join(".claude-plugin", "plugin.json");
const PLUGIN_SKILLS_FOLDER = "skills";
const PROJECT_SETTINGS_FILE = join(".claude", "settings.json");

const recordSchema = z.record(z.string(), z.unknown());

const marketplaceSchema = z.object({
  source: z.object({ source: z.literal("github"), repo: z.string().min(1) }),
});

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
  githubRepository: string | null;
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

function githubRepositories(text: string | null): Map<string, string> {
  const repositories = new Map<string, string>();
  for (const [marketplace, raw] of Object.entries(
    parsed(recordSchema, text) ?? {},
  )) {
    const known = marketplaceSchema.safeParse(raw);
    if (known.success) {
      repositories.set(marketplace, known.data.source.repo);
    }
  }
  return repositories;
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

function installedEntriesOf({
  knownMarketplaces,
  installedPlugins,
}: {
  knownMarketplaces: string | null;
  installedPlugins: string | null;
}): InstalledEntry[] {
  const repositories = githubRepositories(knownMarketplaces);
  const installed = parsed(installedPluginsSchema, installedPlugins);
  return Object.entries(installed?.plugins ?? {}).flatMap(([key, installs]) => {
    const separator = key.lastIndexOf(KEY_SEPARATOR);
    const entry = separator === -1 ? key : key.slice(0, separator);
    const marketplace = separator === -1 ? null : key.slice(separator + 1);
    const githubRepository =
      marketplace === null ? null : (repositories.get(marketplace) ?? null);
    return [...installPathsOf(installs)].map((installPath) => ({
      key,
      entry,
      githubRepository,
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
  const [knownMarketplaces, installedPlugins] = await Promise.all([
    reader.read(join(configFolder, KNOWN_MARKETPLACES_FILE)),
    reader.read(join(configFolder, INSTALLED_PLUGINS_FILE)),
  ]);
  return Promise.all(
    installedEntriesOf({ knownMarketplaces, installedPlugins }).map(
      async ({ key, entry, githubRepository, installPath }) => {
        const [manifest, skills] = await Promise.all([
          reader.read(join(installPath, PLUGIN_MANIFEST_FILE)),
          reader.folders(join(installPath, PLUGIN_SKILLS_FOLDER)),
        ]);
        return {
          key,
          name: manifestNameOf(manifest) ?? entry,
          githubRepository,
          skills,
        };
      },
    ),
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
