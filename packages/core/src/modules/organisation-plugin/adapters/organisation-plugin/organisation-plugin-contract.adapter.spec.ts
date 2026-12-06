import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/fake-organisation-plugin.adapter";
import { GitOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/git-organisation-plugin.adapter";
import type { OrganisationPluginPort } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

interface Publication {
  namespace: string | null;
}

interface World {
  port: OrganisationPluginPort;
  folder: (name: string) => string;
  publish: (repository: string, publication: Publication) => Promise<void>;
  withdraw: (repository: string) => Promise<void>;
  close: () => Promise<void>;
}

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
}

interface GitBed {
  top: string;
  origin: string;
  port: GitOrganisationPluginAdapter;
  logger: FakeLoggerAdapter;
  close: () => Promise<void>;
}

async function gitBed(searchPath: string = SETUP_ENV.PATH): Promise<GitBed> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-plugin-")));
  const origin = join(top, "origin");
  const bed = await bootRealProcessService();
  const logger = new FakeLoggerAdapter();
  const port = new GitOrganisationPluginAdapter({
    processes: bed.service,
    shell: {
      whenUsable: () => Promise.resolve(),
      agentEnvironment: (extra: Record<string, string>) => ({
        PATH: searchPath,
        HOME: top,
        ...extra,
      }),
    },
    logger,
    origin: `file://${origin}`,
    protocols: ["https", "ssh", "file"],
  });
  return {
    top,
    origin,
    port,
    logger,
    close: async () => {
      await bed.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

interface PublishedAt extends Publication {
  origin: string;
  repository: string;
}

async function publishAt({
  origin,
  repository,
  namespace,
}: PublishedAt): Promise<void> {
  const root = join(origin, repository);
  const fresh = spawnSync("git", ["rev-parse"], {
    cwd: root,
    env: SETUP_ENV,
  });
  if (fresh.error !== undefined || fresh.status !== 0) {
    await mkdir(root, { recursive: true });
    git(root, "init", "--quiet", "--initial-branch=main");
  }
  await rm(join(root, ".claude-plugin"), { recursive: true, force: true });
  if (namespace !== null) {
    await mkdir(join(root, ".claude-plugin"));
    await writeFile(
      join(root, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: namespace }),
    );
  }
  await writeFile(join(root, "README.md"), `${namespace ?? "none"}\n`);
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "-m", "publish");
}

async function onDisk(): Promise<World> {
  const { top, origin, port, close } = await gitBed();
  return {
    port,
    folder: (name) => join(top, "clones", name),
    publish: (repository, publication) =>
      publishAt({ origin, repository, ...publication }),
    withdraw: async (repository) => {
      await rm(join(origin, repository), { recursive: true, force: true });
    },
    close,
  };
}

function inMemory(): Promise<World> {
  const port = new FakeOrganisationPluginAdapter();
  return Promise.resolve({
    port,
    folder: (name) => `/fake/organisation-plugins/${name}`,
    publish: (repository, { namespace }) => {
      port.publish(repository, { namespace });
      return Promise.resolve();
    },
    withdraw: (repository) => {
      port.withdraw(repository);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "GitOrganisationPluginAdapter", create: onDisk },
  { name: "FakeOrganisationPluginAdapter", create: inMemory },
])("$name keeps the organisation plugin port's contract", ({ create }) => {
  let world: World;

  afterEach(async () => {
    await world.close();
  });

  it("clones a published plugin and reads its namespace from plugin.json", async () => {
    world = await create();
    await world.publish("northwind/agent-skills", { namespace: "northwind" });
    const folder = world.folder("agent-skills");

    const cloned = await world.port.clone({
      repository: "northwind/agent-skills",
      folder,
    });

    expect(cloned).toBe(true);
    expect(await world.port.namespace(folder)).toBe("northwind");
  });

  it("takes the folder's name as the namespace when the plugin names none", async () => {
    world = await create();
    await world.publish("northwind/agent-skills", { namespace: null });
    const folder = world.folder("agent-skills");

    await world.port.clone({ repository: "northwind/agent-skills", folder });

    expect(await world.port.namespace(folder)).toBe("agent-skills");
  });

  it("brings a clone up to what the plugin publishes now", async () => {
    world = await create();
    await world.publish("northwind/agent-skills", { namespace: "northwind" });
    const folder = world.folder("agent-skills");
    await world.port.clone({ repository: "northwind/agent-skills", folder });
    await world.publish("northwind/agent-skills", { namespace: "acme" });

    const updated = await world.port.update({
      repository: "northwind/agent-skills",
      folder,
    });

    expect(updated).toBe(true);
    expect(await world.port.namespace(folder)).toBe("acme");
  });

  it("fails to clone a repository nobody publishes, and leaves no clone", async () => {
    world = await create();
    const folder = world.folder("missing");

    const cloned = await world.port.clone({
      repository: "northwind/missing",
      folder,
    });

    expect(cloned).toBe(false);
    expect(await world.port.namespace(folder)).toBeNull();
  });

  it("fails to update a clone once its repository is gone, and keeps the clone", async () => {
    world = await create();
    await world.publish("northwind/agent-skills", { namespace: "northwind" });
    const folder = world.folder("agent-skills");
    await world.port.clone({ repository: "northwind/agent-skills", folder });
    await world.withdraw("northwind/agent-skills");

    const updated = await world.port.update({
      repository: "northwind/agent-skills",
      folder,
    });

    expect(updated).toBe(false);
    expect(await world.port.namespace(folder)).toBe("northwind");
  });

  it("fails to update a folder that holds no clone", async () => {
    world = await create();

    expect(
      await world.port.update({
        repository: "northwind/agent-skills",
        folder: world.folder("never-cloned"),
      }),
    ).toBe(false);
  });

  it("knows no namespace for a folder that holds no clone", async () => {
    world = await create();

    expect(await world.port.namespace(world.folder("never-cloned"))).toBeNull();
  });

  it("lists the folders that hold clones, and removes one with its clones", async () => {
    world = await create();
    await world.publish("northwind/agent-skills", { namespace: "northwind" });
    const parent = world.folder("organisations");
    const northwind = join(parent, "northwind", "agent-skills");
    const contoso = join(parent, "contoso", "agent-skills");
    for (const folder of [northwind, contoso]) {
      await world.port.clone({ repository: "northwind/agent-skills", folder });
    }

    const listed = await world.port.folders(parent);
    await world.port.remove(join(parent, "northwind"));

    expect(listed.toSorted()).toEqual(["contoso", "northwind"]);
    expect(await world.port.folders(parent)).toEqual(["contoso"]);
    expect(await world.port.namespace(northwind)).toBeNull();
    expect(await world.port.namespace(contoso)).toBe("northwind");
  });

  it("lists no folder, and removes nothing, where nothing was cloned", async () => {
    world = await create();
    const parent = world.folder("organisations");

    await world.port.remove(join(parent, "northwind"));

    expect(await world.port.folders(parent)).toEqual([]);
  });
});

describe("GitOrganisationPluginAdapter when the plugin origin changes", () => {
  const beds: GitBed[] = [];

  afterEach(async () => {
    await Promise.all(beds.splice(0).map((bed) => bed.close()));
  });

  it("updates a clone from the origin it is given now, not the one it was cloned from", async () => {
    const before = await gitBed();
    const after = await gitBed();
    beds.push(before, after);
    await publishAt({
      origin: before.origin,
      repository: "northwind/agent-skills",
      namespace: "northwind",
    });
    await publishAt({
      origin: after.origin,
      repository: "northwind/agent-skills",
      namespace: "acme",
    });
    const folder = join(before.top, "clones", "agent-skills");
    await before.port.clone({ repository: "northwind/agent-skills", folder });

    const updated = await after.port.update({
      repository: "northwind/agent-skills",
      folder,
    });

    expect(updated).toBe(true);
    expect(await after.port.namespace(folder)).toBe("acme");
  });
});

describe("GitOrganisationPluginAdapter with no git on the PATH", () => {
  let bed: GitBed;

  afterEach(async () => {
    await bed.close();
  });

  it("clones nothing and says why", async () => {
    bed = await gitBed("/nowhere");

    const cloned = await bed.port.clone({
      repository: "northwind/agent-skills",
      folder: join(bed.top, "clones", "agent-skills"),
    });

    expect(cloned).toBe(false);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "no git on the PATH for the organisation plugin",
      }),
    );
  });
});
