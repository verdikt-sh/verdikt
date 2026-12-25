import type { INestApplicationContext } from "@nestjs/common";
import { CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { FakeFolderPickerAdapter } from "@repo/core/modules/repo/adapters/folder-picker/fake-folder-picker.adapter";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { SHELL_ENVIRONMENT_PORT } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { CLAUDE_PLUGINS_PORT } from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import { InMemoryClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/in-memory-claude-plugins.adapter";
import { InMemoryKeptPluginsAdapter } from "@repo/core/modules/skill/adapters/kept-plugins/in-memory-kept-plugins.adapter";
import {
  KEPT_PLUGINS_PORT,
  type KeptPlugin,
} from "@repo/core/modules/skill/adapters/kept-plugins/kept-plugins.port";
import {
  IN_MEMORY_HOME,
  InMemorySkillDiskAdapter,
} from "@repo/core/modules/skill/adapters/skill-disk/in-memory-skill-disk.adapter";
import { SKILL_DISK_PORT } from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { CoreSkillModule } from "@repo/core/modules/skill/skill.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  organisationPluginOverrides,
  type PluginBedOptions,
} from "@repo/core/test-utils/organisation-plugin-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";

export { IN_MEMORY_HOME };

export const SKILL_BED_ROOT = "/code/platform";

export interface SkillBed {
  module: TestingModule;
  disk: InMemorySkillDiskAdapter;
  claudePlugins: InMemoryClaudePluginsAdapter;
  queries: QueryBus;
  repoId: string;
}

export interface SkillBedOptions {
  launchEnv?: Record<string, string>;
  plugin?: PluginBedOptions;
}

export async function bootSkills(
  options: SkillBedOptions = {},
): Promise<SkillBed> {
  const disk = new InMemorySkillDiskAdapter();
  const claudePlugins = new InMemoryClaudePluginsAdapter();
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: "/usr/bin", ...options.launchEnv };
  const picker = new FakeFolderPickerAdapter();
  const plugin = organisationPluginOverrides(options.plugin);
  const { module, clock } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake", ...plugin.env },
    imports: [
      CqrsModule.forRoot(),
      CoreProcessModule.forRoot({ watchdogArgs: [] }),
      ...soloServerModules(),
      CoreRepoModule.forRoot({ pickFolder: () => picker.pick() }),
      CoreSkillModule,
    ],
    overrides: [
      { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      { provide: SKILL_DISK_PORT, useValue: disk },
      { provide: CLAUDE_PLUGINS_PORT, useValue: claudePlugins },
      ...plugin.overrides,
    ],
  });
  await module.init();
  await module.get(OrganisationPluginService).refresh();
  const repo = RepoAggregate.add({
    id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
    root: SKILL_BED_ROOT,
    at: clock.now(),
  });
  await module.get<symbol, RepoRepositoryPort>(REPO_REPOSITORY).save(repo);
  return {
    module,
    disk,
    claudePlugins,
    queries: module.get(QueryBus),
    repoId: repo.id,
  };
}

export function fakeSkillDiskOf(
  app: INestApplicationContext,
): InMemorySkillDiskAdapter {
  const disk = app.get<symbol, unknown>(SKILL_DISK_PORT, { strict: false });
  if (!(disk instanceof InMemorySkillDiskAdapter)) {
    throw new TypeError("the app does not run the in-memory skill disk");
  }
  return disk;
}

export function keepPlugin(
  app: INestApplicationContext,
  plugin: KeptPlugin,
): void {
  const kept = app.get<symbol, unknown>(KEPT_PLUGINS_PORT, { strict: false });
  if (!(kept instanceof InMemoryKeptPluginsAdapter)) {
    throw new TypeError("the app does not keep its plugins in memory");
  }
  kept.keep(plugin);
}

export interface ClaudePluginOnDisk {
  key: string;
  name: string;
  githubRepository: string | null;
  skills: readonly string[];
}

export function installClaudePlugins(
  adapter: InMemoryClaudePluginsAdapter,
  {
    configFolder = `${IN_MEMORY_HOME}/.claude`,
    plugins,
  }: { configFolder?: string; plugins: readonly ClaudePluginOnDisk[] },
): void {
  const marketplaces: Record<string, unknown> = {};
  const installed: Record<string, unknown> = {};
  for (const { key, name, githubRepository, skills } of plugins) {
    const [, marketplace = ""] = key.split("@");
    const installPath = `${configFolder}/plugins/cache/${key}`;
    marketplaces[marketplace] = {
      source:
        githubRepository === null
          ? { source: "directory", path: `/elsewhere/${marketplace}` }
          : { source: "github", repo: githubRepository },
    };
    installed[key] = [{ scope: "user", installPath }];
    adapter.put(
      `${installPath}/.claude-plugin/plugin.json`,
      JSON.stringify({ name }),
    );
    for (const skill of skills) {
      adapter.put(`${installPath}/skills/${skill}/SKILL.md`, "");
    }
  }
  adapter.put(
    `${configFolder}/plugins/known_marketplaces.json`,
    JSON.stringify(marketplaces),
  );
  adapter.put(
    `${configFolder}/plugins/installed_plugins.json`,
    JSON.stringify({ version: 2, plugins: installed }),
  );
}

export function enableClaudePlugins(
  adapter: InMemoryClaudePluginsAdapter,
  { repoRoot, keys }: { repoRoot: string; keys: readonly string[] },
): void {
  adapter.put(
    `${repoRoot}/.claude/settings.json`,
    JSON.stringify({
      enabledPlugins: Object.fromEntries(keys.map((key) => [key, true])),
    }),
  );
}
