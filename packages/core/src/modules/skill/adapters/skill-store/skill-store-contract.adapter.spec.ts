import {
  access,
  constants,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemorySkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/in-memory-skill-store.adapter";
import { NodeSkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/node-skill-store.adapter";
import type { SkillStorePort } from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", { spy: true });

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
});

describe("NodeSkillStoreAdapter on a real disk", () => {
  it("keeps a version saved again as it is being forgotten", async () => {
    const { store, read, close } = await onDisk();
    const { rm: realRm } =
      await vi.importActual<typeof import("node:fs/promises")>(
        "node:fs/promises",
      );
    const version = { digest: ONE, files: filesOf("one") };
    try {
      await store.save(version);
      const savedAgain: Promise<void>[] = [];
      vi.mocked(rm).mockImplementationOnce((path, options) => {
        savedAgain.push(store.save(version));
        return realRm(path, options);
      });

      await store.keepVersions({ digests: NONE, savedBefore: FAR });
      expect(savedAgain).toHaveLength(1);
      await Promise.all(savedAgain);

      const plugin = await store.openPlugin({
        id: "run",
        name: "verdikt-flow",
        skills: [{ folder: "judge", digest: ONE }],
      });
      await expect(read(plugin, "skills/judge/SKILL.md")).resolves.toBe("one");
    } finally {
      vi.mocked(rm).mockReset();
      await close();
    }
  });

  it("forgets the other versions when a launch puts its own in place meanwhile", async () => {
    const top = await mkdtemp(join(tmpdir(), "verdikt-skill-store-"));
    const versions = join(top, "versions");
    const written = join(versions, ".tmp-launch");
    const store = new NodeSkillStoreAdapter({
      versions,
      plugins: join(top, "plugins"),
    });
    const { stat: realStat } =
      await vi.importActual<typeof import("node:fs/promises")>(
        "node:fs/promises",
      );
    try {
      await store.save({ digest: ONE, files: filesOf("one") });
      await mkdir(written);
      vi.mocked(stat).mockImplementation(async (path) => {
        if (path === written) {
          await rename(written, join(versions, TWO));
        }
        return realStat(path);
      });

      await store.keepVersions({ digests: NONE, savedBefore: FAR });

      expect(await readdir(versions)).toEqual([TWO]);
    } finally {
      vi.mocked(stat).mockReset();
      await rm(top, { recursive: true, force: true });
    }
  });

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
