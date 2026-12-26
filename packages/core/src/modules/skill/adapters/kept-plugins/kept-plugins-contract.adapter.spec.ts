import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryKeptPluginsAdapter } from "@repo/core/modules/skill/adapters/kept-plugins/in-memory-kept-plugins.adapter";
import type { KeptPluginsPort } from "@repo/core/modules/skill/adapters/kept-plugins/kept-plugins.port";
import { NodeKeptPluginsAdapter } from "@repo/core/modules/skill/adapters/kept-plugins/node-kept-plugins.adapter";
import { afterEach, describe, expect, it } from "vitest";

const ORGANISATION = "0193f5a0-7c1e-7a00-8000-000000000001";
const roots: string[] = [];

interface Kept {
  port: KeptPluginsPort;
  root: string;
  clone(path: string, manifest: string | null): Promise<void>;
}

async function nodeKept(): Promise<Kept> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-kept-plugins-"));
  roots.push(root);
  return {
    port: new NodeKeptPluginsAdapter(root),
    root,
    clone: async (path, manifest) => {
      const folder = join(root, path);
      await mkdir(join(folder, ".git"), { recursive: true });
      if (manifest !== null) {
        await mkdir(join(folder, ".claude-plugin"));
        await writeFile(join(folder, ".claude-plugin/plugin.json"), manifest);
      }
    },
  };
}

function inMemoryKept(): Promise<Kept> {
  const port = new InMemoryKeptPluginsAdapter();
  const root = "/data/organisation-plugins";
  return Promise.resolve({
    port,
    root,
    clone: (path, manifest) => {
      port.keep({
        folder: `${root}/${path}`,
        namespace: manifest === null ? "agent-skills" : "northwind",
      });
      return Promise.resolve();
    },
  });
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe.each([
  ["NodeKeptPluginsAdapter", nodeKept],
  ["InMemoryKeptPluginsAdapter", inMemoryKept],
] as const)("%s", (_name, create) => {
  it("lists nothing on a device that never had a plugin", async () => {
    const { port } = await create();

    await expect(port.list()).resolves.toEqual([]);
  });

  it("names a clone after its manifest, or its folder when it has none", async () => {
    const { port, root, clone } = await create();
    await clone(
      `${ORGANISATION}/northwind/agent-skills`,
      '{"name":"northwind"}',
    );
    await clone(`${ORGANISATION}/other/agent-skills`, null);

    await expect(port.list()).resolves.toEqual([
      {
        folder: `${root}/${ORGANISATION}/northwind/agent-skills`,
        namespace: "northwind",
      },
      {
        folder: `${root}/${ORGANISATION}/other/agent-skills`,
        namespace: "agent-skills",
      },
    ]);
  });
});

describe("NodeKeptPluginsAdapter on disk", () => {
  it("finds a clone an earlier version left with no organisation in its path, and skips what is not a clone", async () => {
    const { port, root, clone } = await nodeKept();
    await clone("northwind/agent-skills", '{"name":"no spaces allowed"}');
    await mkdir(join(root, "northwind/.agent-skills-1f2e/.git"), {
      recursive: true,
    });
    await mkdir(join(root, "empty/folder"), { recursive: true });

    await expect(port.list()).resolves.toEqual([
      {
        folder: `${root}/northwind/agent-skills`,
        namespace: "agent-skills",
      },
    ]);
  });
});
