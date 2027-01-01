import {
  link,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CommandStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/command-stored-files.adapter";
import { InMemoryStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/in-memory-stored-files.adapter";
import type { StoredFilesPort } from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const BLOCK = 4096;

interface World {
  port: StoredFilesPort;
  root: string;
  write: (path: string, bytes: number) => Promise<void>;
  close: () => Promise<void>;
}

async function onDisk(): Promise<World> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-stored-")));
  const processes = await bootRealProcessService();
  return {
    port: new CommandStoredFilesAdapter(processes.service),
    root,
    write: async (path, bytes) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), new Uint8Array(bytes).fill(7));
    },
    close: async () => {
      await processes.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function inMemory(): Promise<World> {
  const port = new InMemoryStoredFilesAdapter();
  const root = "/stored";
  return Promise.resolve({
    port,
    root,
    write: (path, bytes) => {
      port.files.set(join(root, path), bytes);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["CommandStoredFilesAdapter", onDisk],
  ["InMemoryStoredFilesAdapter", inMemory],
])("%s", (_, open) => {
  let world: World;

  beforeEach(async () => {
    world = await open();
  });

  afterEach(async () => {
    await world.close();
  });

  function at(path: string): string {
    return join(world.root, path);
  }

  it("finds what is named so in folders, whatever the case, a glob taken as it is", async () => {
    await world.write("app/node_modules/dist/a.js", 1);
    await world.write("app/DIST/b[1].js", 1);
    await world.write("app/other/b1.js", 1);

    const found = await world.port.namedIn({
      folders: [at("app")],
      names: ["dist", "b[1]*"],
    });

    expect(found.toSorted()).toEqual([
      at("app/DIST"),
      at("app/DIST/b[1].js"),
      at("app/node_modules/dist"),
    ]);
    await expect(
      world.port.namedIn({ folders: [at("app")], names: ["dist/*"] }),
    ).resolves.toHaveLength(2);
    await expect(
      world.port.namedIn({ folders: [], names: ["dist"] }),
    ).resolves.toEqual([]);
  });

  it("sizes files and folders, each counted alone, and leaves out what is not there", async () => {
    await world.write("app/one.bin", 4 * BLOCK);
    await world.write("app/deep/two.bin", 8 * BLOCK);

    const sizes = await world.port.bytesOf([
      at("app"),
      at("app/deep"),
      at("gone"),
      at("app/one.bin"),
    ]);

    expect([...sizes.keys()]).toEqual([
      at("app"),
      at("app/deep"),
      at("app/one.bin"),
    ]);
    expect(sizes.get(at("app/one.bin"))).toBe(4 * BLOCK);
    expect(sizes.get(at("app/deep"))).toBeGreaterThanOrEqual(8 * BLOCK);
    expect(sizes.get(at("app"))).toBeGreaterThanOrEqual(12 * BLOCK);
  });

  it("sizes a folder and what it holds, at any depth, files and odd names included", async () => {
    const inside = [
      "node_modules",
      ".env",
      "apps/web/dist",
      "a/b/c/d/e/deep",
      "two\nlines",
      "gone",
    ];
    await world.write("app/kept.ts", BLOCK);
    await world.write("app/node_modules/big.bin", 16 * BLOCK);
    await world.write("app/.env", BLOCK);
    await world.write("app/apps/web/dist/a.js", 2 * BLOCK);
    await world.write("app/a/b/c/d/e/deep/b.js", 3 * BLOCK);
    await world.write("app/two\nlines/c.js", 5 * BLOCK);

    const sizes = await world.port.bytesInside({
      folder: at("app"),
      paths: inside,
    });

    expect(sizes).toEqual(
      await world.port.bytesOf([
        at("app"),
        ...inside.map((path) => at(`app/${path}`)),
      ]),
    );
    expect(sizes.get(at("app/.env"))).toBe(BLOCK);
    expect(sizes.has(at("app/gone"))).toBe(false);
  });

  it("sizes nothing when asked nothing, and names nothing in a folder that is not there", async () => {
    await expect(world.port.bytesOf([])).resolves.toEqual(new Map());
    await expect(world.port.namesIn(at("gone"))).resolves.toEqual([]);
  });

  it("says when what is there was written, and nothing of what is not", async () => {
    await world.write("app/one.bin", BLOCK);

    const written = await world.port.writtenAtOf([
      at("app/one.bin"),
      at("gone"),
    ]);

    expect([...written.keys()]).toEqual([at("app/one.bin")]);
  });

  it("sizes names with spaces, quotes, accents and line breaks", async () => {
    const paths = ["a b", "it's", "two\nlines", "é"].map((name) =>
      at(`odd/${name}`),
    );
    for (const path of paths) {
      await world.write(path.slice(world.root.length + 1), BLOCK);
    }

    await expect(world.port.bytesOf(paths)).resolves.toEqual(
      new Map(paths.map((path) => [path, BLOCK])),
    );
  });

  it("sizes more paths than one command takes", async () => {
    const names = Array.from(
      { length: 450 },
      (__, index) => `many/${String(index)}`,
    );
    await Promise.all(names.map((name) => world.write(name, BLOCK)));

    const sizes = await world.port.bytesOf(names.map((name) => at(name)));

    expect(sizes.size).toBe(names.length);
  });

  it("removes what it is given and nothing beside it", async () => {
    await world.write("app/cache/a.js", BLOCK);
    await world.write("app/cache_kept/a.js", BLOCK);

    await world.port.remove([at("app/cache"), at("app/gone")]);

    await expect(world.port.namesIn(at("app"))).resolves.toEqual([
      "cache_kept",
    ]);
  });
});

describe("CommandStoredFilesAdapter, on links", () => {
  let world: World;

  beforeEach(async () => {
    world = await onDisk();
  });

  afterEach(async () => {
    await world.close();
  });

  it("counts a file two folders share in each of them", async () => {
    await world.write("one/big.bin", 256 * BLOCK);
    await world.write("two/small.bin", BLOCK);
    await link(
      join(world.root, "one/big.bin"),
      join(world.root, "two/big.bin"),
    );

    const sizes = await world.port.bytesOf([
      join(world.root, "one"),
      join(world.root, "two"),
    ]);

    expect(Math.min(...sizes.values())).toBeGreaterThanOrEqual(256 * BLOCK);
  });

  it("neither sizes nor removes what a link points to", async () => {
    await world.write("outside/big.bin", 256 * BLOCK);
    await world.write("app/own.bin", BLOCK);
    await symlink(join(world.root, "outside"), join(world.root, "app/linked"));
    const linked = join(world.root, "app/linked");

    const sizes = await world.port.bytesOf([join(world.root, "app"), linked]);
    await world.port.remove([linked]);

    expect(Math.max(...sizes.values())).toBeLessThan(8 * BLOCK);
    await expect(world.port.namesIn(join(world.root, "app"))).resolves.toEqual([
      "own.bin",
    ]);
    await expect(
      world.port.namesIn(join(world.root, "outside")),
    ).resolves.toEqual(["big.bin"]);
  });
});
