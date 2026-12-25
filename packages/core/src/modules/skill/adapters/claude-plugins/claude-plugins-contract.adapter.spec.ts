import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { ClaudePluginsPort } from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import { InMemoryClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/in-memory-claude-plugins.adapter";
import { NodeClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/node-claude-plugins.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: ClaudePluginsPort;
  root: string;
  write: (path: string, text: string) => Promise<void>;
  close: () => Promise<void>;
}

async function realDisk(): Promise<Disk> {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-plugins-")),
  );
  return {
    port: new NodeClaudePluginsAdapter(new FakeLoggerAdapter()),
    root,
    write: async (path, text) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryClaudePluginsAdapter();
  return Promise.resolve({
    port,
    root: "/fake/disk",
    write: (path, text) => {
      port.put(path, text);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeClaudePluginsAdapter", realDisk],
  ["InMemoryClaudePluginsAdapter", memoryDisk],
])("%s", (_name, open) => {
  let disk: Disk;
  let config: string;
  let repo: string;

  beforeEach(async () => {
    disk = await open();
    config = join(disk.root, "claude");
    repo = join(disk.root, "platform");
  });

  afterEach(async () => {
    await disk.close();
  });

  function installPath(plugin: string): string {
    return join(config, "plugins", "cache", plugin);
  }

  async function writeJson(path: string, value: unknown): Promise<void> {
    await disk.write(path, JSON.stringify(value));
  }

  async function install(
    key: string,
    { manifest, skills }: { manifest: string | null; skills: string[] },
  ): Promise<void> {
    const path = installPath(key);
    if (manifest !== null) {
      await disk.write(join(path, ".claude-plugin", "plugin.json"), manifest);
    }
    for (const skill of skills) {
      await disk.write(join(path, "skills", skill, "SKILL.md"), "");
    }
  }

  async function writeInstalled(keys: string[]): Promise<void> {
    await writeJson(join(config, "plugins", "installed_plugins.json"), {
      version: 2,
      plugins: Object.fromEntries(
        keys.map((key) => [
          key,
          [{ scope: "user", installPath: installPath(key), version: "1.0.0" }],
        ]),
      ),
    });
  }

  async function writeMarketplaces(): Promise<void> {
    await writeJson(join(config, "plugins", "known_marketplaces.json"), {
      northwind: {
        source: { source: "github", repo: "northwind/agent-skills" },
        installLocation: join(config, "plugins", "marketplaces", "northwind"),
      },
      lab: {
        source: { source: "directory", path: "/somewhere/lab" },
      },
    });
  }

  it("finds no plugin and no enabled one when Claude Code wrote no file", async () => {
    await expect(disk.port.installed(config)).resolves.toEqual([]);
    await expect(disk.port.enabled(repo)).resolves.toEqual(new Set());
  });

  it("tells each installed plugin by its key, its manifest name, its GitHub repository and its skill folders", async () => {
    await writeMarketplaces();
    await writeInstalled(["nw-tools@northwind", "probe@lab"]);
    await install("nw-tools@northwind", {
      manifest: JSON.stringify({ name: "northwind-tools", version: "1.0.0" }),
      skills: ["release", "triage"],
    });
    await install("probe@lab", { manifest: null, skills: ["ferret"] });

    const installed = await disk.port.installed(config);

    expect(installed).toHaveLength(2);
    expect(installed).toEqual(
      expect.arrayContaining([
        {
          key: "nw-tools@northwind",
          name: "northwind-tools",
          githubRepository: "northwind/agent-skills",
          skills: expect.arrayContaining(["release", "triage"]),
        },
        {
          key: "probe@lab",
          name: "probe",
          githubRepository: null,
          skills: ["ferret"],
        },
      ]),
    );
  });

  it("names a plugin after its entry when its manifest is not JSON, and lists no skill without a skills folder", async () => {
    await writeMarketplaces();
    await writeInstalled(["nw-tools@northwind"]);
    await install("nw-tools@northwind", { manifest: "{ name:", skills: [] });

    await expect(disk.port.installed(config)).resolves.toEqual([
      {
        key: "nw-tools@northwind",
        name: "nw-tools",
        githubRepository: "northwind/agent-skills",
        skills: [],
      },
    ]);
  });

  it("names a plugin after its entry when its manifest gives a blank name, and after its whole key when it names no marketplace", async () => {
    await writeMarketplaces();
    await writeInstalled(["nw-tools@northwind", "loose"]);
    await install("nw-tools@northwind", {
      manifest: JSON.stringify({ name: "  " }),
      skills: [],
    });

    const installed = await disk.port.installed(config);

    expect(installed.map(({ key, name }) => [key, name])).toEqual([
      ["nw-tools@northwind", "nw-tools"],
      ["loose", "loose"],
    ]);
  });

  it("knows no GitHub repository when the marketplaces file is not JSON or lacks the marketplace", async () => {
    await disk.write(
      join(config, "plugins", "known_marketplaces.json"),
      "not json",
    );
    await writeInstalled(["nw-tools@northwind", "loose"]);

    await expect(disk.port.installed(config)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "nw-tools@northwind",
          githubRepository: null,
        }),
        expect.objectContaining({ key: "loose", githubRepository: null }),
      ]),
    );
  });

  it("finds no plugin when the installed plugins file is not JSON or not of its shape", async () => {
    await disk.write(
      join(config, "plugins", "installed_plugins.json"),
      "{ broken",
    );
    await expect(disk.port.installed(config)).resolves.toEqual([]);

    await writeJson(join(config, "plugins", "installed_plugins.json"), {
      version: 2,
      plugins: { "odd@northwind": [{ scope: "user" }], "bad@northwind": 3 },
    });
    await expect(disk.port.installed(config)).resolves.toEqual([]);
  });

  it("tells the plugins the repo's committed settings enable, and leaves out a disabled one", async () => {
    await writeJson(join(repo, ".claude", "settings.json"), {
      enabledPlugins: {
        "nw-tools@northwind": true,
        "probe@lab": false,
        "odd@lab": "yes",
      },
    });

    await expect(disk.port.enabled(repo)).resolves.toEqual(
      new Set(["nw-tools@northwind"]),
    );
  });

  it("finds no enabled plugin in settings that are not JSON", async () => {
    await disk.write(join(repo, ".claude", "settings.json"), "{");

    await expect(disk.port.enabled(repo)).resolves.toEqual(new Set());
  });

  it("finds no enabled plugin in settings that enable none", async () => {
    await writeJson(join(repo, ".claude", "settings.json"), {
      permissions: { allow: [] },
    });

    await expect(disk.port.enabled(repo)).resolves.toEqual(new Set());
  });
});

describe("NodeClaudePluginsAdapter on a real disk", () => {
  let root: string;
  let logger: FakeLoggerAdapter;
  let port: NodeClaudePluginsAdapter;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-plugins-")));
    logger = new FakeLoggerAdapter();
    port = new NodeClaudePluginsAdapter(logger);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function installAt(path: string): Promise<void> {
    await mkdir(join(root, "plugins"), { recursive: true });
    await writeFile(
      join(root, "plugins", "installed_plugins.json"),
      JSON.stringify({
        version: 2,
        plugins: { "kit@zoo": [{ installPath: path }] },
      }),
    );
  }

  it("lists skill folders and linked ones, not files, without a warning", async () => {
    const path = join(root, "cache", "kit");
    const elsewhere = join(root, "shared", "okapi");
    await mkdir(join(path, "skills", "release"), { recursive: true });
    await mkdir(elsewhere, { recursive: true });
    await symlink(elsewhere, join(path, "skills", "okapi"));
    await writeFile(join(path, "skills", "notes.md"), "Not a skill.\n");
    await installAt(path);

    const [plugin] = await port.installed(root);

    expect(plugin?.skills.toSorted()).toEqual(["okapi", "release"]);
    expect(logger.entries).toEqual([]);
  });

  it("knows no skill in a folder it cannot list, and says so", async () => {
    const path = join(root, "cache", "kit");
    await mkdir(join(path, "skills", "release"), { recursive: true });
    await installAt(path);
    await chmod(join(path, "skills"), 0o000);
    const installed = await port.installed(root);
    await chmod(join(path, "skills"), 0o755);

    expect(installed).toEqual([
      expect.objectContaining({ key: "kit@zoo", skills: [] }),
    ]);
    expect(logger.entries).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "plugin skills folder unreadable",
      }),
    ]);
  });

  it("finds no enabled plugin in settings it cannot read, and says so", async () => {
    const settings = join(root, ".claude", "settings.json");
    await mkdir(settings, { recursive: true });

    await expect(port.enabled(root)).resolves.toEqual(new Set());
    expect(logger.entries).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "plugin file unreadable",
      }),
    ]);
  });
});
