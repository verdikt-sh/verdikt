import { access, constants, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemorySkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/in-memory-skill-store.adapter";
import { NodeSkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/node-skill-store.adapter";
import type { SkillStorePort } from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ONE = "1".repeat(64);
const TWO = "2".repeat(64);
const NONE: ReadonlySet<string> = new Set();
const FAR = new Date("2999-01-01T00:00:00.000Z");
const PAST = new Date("2000-01-01T00:00:00.000Z");

interface World {
  store: SkillStorePort;
  read: (plugin: string, path: string) => Promise<string | null>;
  close: () => Promise<void>;
}

async function onDisk(): Promise<World> {
  const top = await mkdtemp(join(tmpdir(), "verdikt-skill-store-"));
  return {
    store: new NodeSkillStoreAdapter({
      versions: join(top, "versions"),
      plugins: join(top, "plugins"),
    }),
    read: (plugin, path) =>
      readFile(join(plugin, path), "utf8").catch(() => null),
    close: () => rm(top, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<World> {
  const store = new InMemorySkillStoreAdapter();
  return Promise.resolve({
    store,
    read: (plugin, path) => Promise.resolve(store.fileIn(plugin, path)),
    close: () => Promise.resolve(),
  });
}

function filesOf(text: string, executable = false) {
  return [
    { path: "SKILL.md", bytes: new TextEncoder().encode(text), executable },
    {
      path: "lib/run.sh",
      bytes: new TextEncoder().encode("echo"),
      executable: true,
    },
  ];
}

describe.each([
  { name: "NodeSkillStoreAdapter", create: onDisk },
  { name: "InMemorySkillStoreAdapter", create: inMemory },
])("$name", ({ create }) => {
  let world: World;

  beforeEach(async () => {
    world = await create();
    await world.store.save({ digest: ONE, files: filesOf("one") });
  });

  afterEach(async () => {
    await world.close();
  });

  function opened(id: string, digest: string): Promise<string> {
    return world.store.openPlugin({
      id,
      name: "verdikt-flow",
      skills: [{ folder: "judge", digest }],
    });
  }

  it("gives a run the saved version of each skill, the same folder every time", async () => {
    await world.store.save({ digest: ONE, files: filesOf("one") });

    const [plugin, again] = await Promise.all([
      opened("run", ONE),
      opened("run", ONE),
    ]);

    expect(again).toBe(plugin);
    await expect(world.read(plugin, "skills/judge/SKILL.md")).resolves.toBe(
      "one",
    );
    await expect(world.read(plugin, "skills/judge/lib/run.sh")).resolves.toBe(
      "echo",
    );
  });

  it("takes the folder of a run away and can give it again", async () => {
    const plugin = await opened("run", ONE);

    await world.store.closePlugin("run");
    await world.store.closePlugin("never-opened");

    await expect(
      world.read(plugin, "skills/judge/SKILL.md"),
    ).resolves.toBeNull();
    await opened("run", ONE);
    await expect(world.read(plugin, "skills/judge/SKILL.md")).resolves.toBe(
      "one",
    );
  });

  it("refuses a version it never saved, and leaves no folder behind", async () => {
    await expect(opened("run", TWO)).rejects.toThrow(TWO);
    await world.store.save({ digest: TWO, files: filesOf("two") });

    const plugin = await opened("run", TWO);

    await expect(world.read(plugin, "skills/judge/SKILL.md")).resolves.toBe(
      "two",
    );
  });

  it("forgets the versions no run needs, once they are old enough, and the folders of the runs that are over", async () => {
    await world.store.save({ digest: TWO, files: filesOf("two") });
    const kept = await opened("kept", ONE);
    const over = await opened("over", TWO);

    await world.store.keepPlugins(new Set(["kept"]));
    await world.store.keepVersions({ digests: NONE, savedBefore: PAST });
    await expect(world.read(over, "skills/judge/SKILL.md")).resolves.toBeNull();
    await expect(world.read(kept, "skills/judge/SKILL.md")).resolves.toBe(
      "one",
    );
    await expect(opened("over", TWO)).resolves.toBe(over);

    await world.store.keepPlugins(NONE);
    await world.store.keepVersions({
      digests: new Set([ONE]),
      savedBefore: FAR,
    });

    await expect(opened("kept", ONE)).resolves.toBe(kept);
    await expect(opened("over", TWO)).rejects.toThrow(TWO);
  });

  it("keeps a version saved again while the unused ones are forgotten", async () => {
    for (let round = 0; round < 40; round += 1) {
      const digest = String(round).padStart(64, "a");
      const save = () => world.store.save({ digest, files: filesOf("one") });
      await save();
      const savedAt = Date.now();
      await vi.waitFor(() => {
        expect(Date.now()).toBeGreaterThan(savedAt + 1);
      });

      await Promise.all([
        world.store.keepVersions({ digests: NONE, savedBefore: new Date() }),
        save(),
      ]);

      await expect(opened(`run-${digest}`, digest)).resolves.toContain(digest);
    }
  });
});

describe("NodeSkillStoreAdapter on a real disk", () => {
  it("writes a plugin Claude Code reads, whose scripts can run", async () => {
    const { store, close } = await onDisk();
    try {
      await store.save({ digest: ONE, files: filesOf("one") });
      const plugin = await store.openPlugin({
        id: "run",
        name: "verdikt-flow",
        skills: [{ folder: "judge", digest: ONE }],
      });

      expect(
        JSON.parse(
          await readFile(join(plugin, ".claude-plugin/plugin.json"), "utf8"),
        ),
      ).toMatchObject({ name: "verdikt-flow" });
      await expect(
        access(join(plugin, "skills/judge/lib/run.sh"), constants.X_OK),
      ).resolves.toBeUndefined();
      await expect(
        access(join(plugin, "skills/judge/SKILL.md"), constants.X_OK),
      ).rejects.toThrow("EACCES");
    } finally {
      await close();
    }
  });
});
