import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

import { InMemoryMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/in-memory-mcp-disk.adapter";
import type { McpDiskPort } from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import { NodeMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/node-mcp-disk.adapter";
import { afterEach, describe, expect, it } from "vitest";

const FILE = ".verdikt/mcp.yaml";
const TEXT = "servers:\n  linear:\n    url: https://mcp.linear.app/mcp\n";
const folders: string[] = [];

interface Disk {
  port: McpDiskPort;
  root: string;
  write(text: string): Promise<void>;
}

async function nodeDisk(): Promise<Disk> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-mcp-disk-"));
  folders.push(root);
  return {
    port: new NodeMcpDiskAdapter(),
    root,
    write: async (text) => {
      await mkdir(join(root, ".verdikt"), { recursive: true });
      await writeFile(join(root, FILE), text);
    },
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryMcpDiskAdapter();
  const root = "/code/app";
  return Promise.resolve({
    port,
    root,
    write: (text) => port.write({ root, path: FILE }, text),
  });
}

afterEach(async () => {
  await Promise.all(
    folders
      .splice(0)
      .map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

describe.each([
  ["NodeMcpDiskAdapter", nodeDisk],
  ["InMemoryMcpDiskAdapter", memoryDisk],
] as const)("%s", (_name, create) => {
  it("reads no file before it is written, then its text", async () => {
    const disk = await create();

    await expect(disk.port.read({ root: disk.root, path: FILE })).resolves.toBe(
      null,
    );
    await disk.write(TEXT);

    await expect(disk.port.read({ root: disk.root, path: FILE })).resolves.toBe(
      TEXT,
    );
  });

  it("names the home folder by its absolute path", async () => {
    const { port } = await create();

    expect(isAbsolute(port.home())).toBe(true);
  });

  it("says a file is missing before it is written, then gives its code", async () => {
    const disk = await create();
    const file = { root: disk.root, path: FILE };

    await expect(disk.port.code(file)).resolves.toEqual({ kind: "missing" });
    await disk.write(TEXT);

    await expect(disk.port.code(file)).resolves.toEqual({
      kind: "file",
      content: TEXT,
    });
  });
});

describe("NodeMcpDiskAdapter on disk", () => {
  it("reads no file through a symbolic link", async () => {
    const disk = await nodeDisk();
    const outside = join(disk.root, "outside.yaml");
    await writeFile(outside, TEXT);
    await mkdir(join(disk.root, ".verdikt"));
    await symlink(outside, join(disk.root, FILE));

    await expect(
      disk.port.read({ root: disk.root, path: FILE }),
    ).resolves.toBeNull();
    await expect(
      disk.port.code({ root: disk.root, path: FILE }),
    ).resolves.toMatchObject({
      kind: "hidden",
      why: "link",
      target: "outside.yaml",
    });
  });
});
