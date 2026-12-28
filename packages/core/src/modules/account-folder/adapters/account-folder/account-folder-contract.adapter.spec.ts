import {
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AccountFolderPort } from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.port";
import { InMemoryAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/in-memory-account-folder.adapter";
import { NodeAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/node-account-folder.adapter";
import { afterEach, describe, expect, it } from "vitest";

const PRIVATE_FOLDER = 0o700;
const PRIVATE_FILE = 0o600;

interface Disk {
  port: AccountFolderPort;
  base: string;
  root: string;
  linkOf(path: string): Promise<string | null>;
  namesUnder(folder: string): Promise<string[]>;
  close(): Promise<void>;
}

async function onDisk(): Promise<Disk> {
  const base = await mkdtemp(join(tmpdir(), "verdikt accounts "));
  const root = join(base, "app data", "claude-accounts");
  return {
    port: new NodeAccountFolderAdapter({ root }),
    base,
    root,
    linkOf: (path) => readlink(path).catch(() => null),
    namesUnder: async (folder) =>
      (await readdir(folder, { recursive: true }).catch(() => [])).toSorted(
        (left, right) => left.localeCompare(right),
      ),
    close: () => rm(base, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<Disk> {
  const base = "/disk";
  const root = join(base, "app data", "claude-accounts");
  const port = new InMemoryAccountFolderAdapter({ root });
  return Promise.resolve({
    port,
    base,
    root,
    linkOf: (path) => Promise.resolve(port.linkOf(path)),
    namesUnder: (folder) =>
      Promise.resolve(
        port.pathsUnder(folder).map((path) => path.slice(folder.length + 1)),
      ),
    close: () => Promise.resolve(),
  });
}

const ADAPTERS = [
  { name: "NodeAccountFolderAdapter", create: onDisk },
  { name: "InMemoryAccountFolderAdapter", create: inMemory },
];

describe.each(ADAPTERS)(
  "$name keeps the account folder port's contract",
  ({ create }) => {
    const opened: Disk[] = [];

    async function open(): Promise<Disk> {
      const disk = await create();
      opened.push(disk);
      return disk;
    }

    afterEach(async () => {
      await Promise.all(opened.splice(0).map((disk) => disk.close()));
    });

    async function withOwnFolder(disk: Disk): Promise<string> {
      const own = join(disk.base, "home", ".claude");
      await disk.port.makeFolder(join(own, "skills"), PRIVATE_FOLDER);
      await disk.port.writeNewFile({
        path: join(own, "skills", "inside.md"),
        text: "inside",
        mode: PRIVATE_FILE,
      });
      await disk.port.writeNewFile({
        path: join(own, "settings.json"),
        text: "{}",
        mode: PRIVATE_FILE,
      });
      return own;
    }

    it("tells the root it was given", async () => {
      const disk = await open();

      expect(disk.port.root()).toBe(disk.root);
    });

    it("tells a missing entry, a folder, a file and a link, without following the link", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      const folder = join(disk.root, "account");
      await disk.port.makeFolder(folder, PRIVATE_FOLDER);
      await disk.port.link(join(own, "skills"), join(folder, "skills"));

      expect({
        missing: await disk.port.entryAt(join(folder, "nothing")),
        folder: await disk.port.entryAt(folder),
        file: await disk.port.entryAt(join(own, "settings.json")),
        link: await disk.port.entryAt(join(folder, "skills")),
      }).toStrictEqual({
        missing: "missing",
        folder: "folder",
        file: "file",
        link: "link",
      });
    });

    it("names the folders in a folder, neither its files nor its links, and none in a missing one", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      await disk.port.makeFolder(join(own, "agents"), PRIVATE_FOLDER);
      await disk.port.link(join(own, "skills"), join(own, "linked"));

      await expect(disk.port.foldersIn(own)).resolves.toEqual([
        "agents",
        "skills",
      ]);
      await expect(disk.port.foldersIn(join(own, "nothing"))).resolves.toEqual(
        [],
      );
    });

    it("tells a path under a file as missing", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);

      expect(
        await disk.port.entryAt(join(own, "settings.json", "inside")),
      ).toBe("missing");
    });

    it("reads a file it wrote, and nothing where there is no file", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);

      expect(await disk.port.readText(join(own, "settings.json"))).toBe("{}");
      expect(await disk.port.readText(join(own, "nothing.json"))).toBeNull();
    });

    it("makes a folder and its parents, and makes it again without failing", async () => {
      const disk = await open();
      const folder = join(disk.root, "account");

      await disk.port.makeFolder(folder, PRIVATE_FOLDER);
      await disk.port.makeFolder(folder, PRIVATE_FOLDER);

      expect(await disk.port.entryAt(folder)).toBe("folder");
    });

    it("never writes over a file that is already there", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);

      await expect(
        disk.port.writeNewFile({
          path: join(own, "settings.json"),
          text: "new",
          mode: PRIVATE_FILE,
        }),
      ).rejects.toThrow("EEXIST");
      expect(await disk.port.readText(join(own, "settings.json"))).toBe("{}");
    });

    it("replaces a file, whether it is there or not", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      const path = join(own, "settings.json");

      await disk.port.replaceFile({ path, text: "new", mode: PRIVATE_FILE });
      await disk.port.replaceFile({
        path: join(own, "other.json"),
        text: "other",
        mode: PRIVATE_FILE,
      });

      expect(await disk.port.readText(path)).toBe("new");
      expect(await disk.port.readText(join(own, "other.json"))).toBe("other");
      expect(await disk.namesUnder(own)).toStrictEqual([
        "other.json",
        "settings.json",
        "skills",
        "skills/inside.md",
      ]);
    });

    it("replaces a link by a file, leaving what it pointed at as it was", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      const path = join(own, "linked.json");
      await disk.port.link(join(own, "settings.json"), path);

      await disk.port.replaceFile({ path, text: "new", mode: PRIVATE_FILE });

      expect(await disk.port.entryAt(path)).toBe("file");
      expect(await disk.port.readText(join(own, "settings.json"))).toBe("{}");
    });

    it("tells where a folder really is, and nothing of a missing one", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      await disk.port.link(join(own, "skills"), join(own, "linked"));

      await expect(disk.port.realPath(join(own, "linked"))).resolves.toBe(
        await disk.port.realPath(join(own, "skills")),
      );
      await expect(
        disk.port.realPath(join(own, "nothing")),
      ).resolves.toBeNull();
    });

    it("links a path to a target, and refuses a path already taken", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      const folder = join(disk.root, "account");
      await disk.port.makeFolder(folder, PRIVATE_FOLDER);

      await disk.port.link(join(own, "skills"), join(folder, "skills"));

      expect(await disk.linkOf(join(folder, "skills"))).toBe(
        join(own, "skills"),
      );
      await expect(
        disk.port.link(join(own, "settings.json"), join(folder, "skills")),
      ).rejects.toThrow("EEXIST");
    });

    it("removes a folder, unlinking its links without following them, and leaves nothing behind under its parent", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      const folder = join(disk.root, "account");
      await disk.port.makeFolder(join(folder, "statsig", "nested"), 0o700);
      await disk.port.writeNewFile({
        path: join(folder, "statsig", "nested", "cache.json"),
        text: "{}",
        mode: PRIVATE_FILE,
      });
      await disk.port.link(join(own, "skills"), join(folder, "skills"));
      await disk.port.link(
        join(own, "settings.json"),
        join(folder, "settings.json"),
      );
      const before = await disk.namesUnder(own);

      await disk.port.removeFolder(folder);

      expect(await disk.port.entryAt(folder)).toBe("missing");
      expect(await disk.namesUnder(disk.root)).toStrictEqual([]);
      expect(await disk.namesUnder(own)).toStrictEqual(before);
      expect(await disk.port.readText(join(own, "skills", "inside.md"))).toBe(
        "inside",
      );
    });

    it("refuses to remove a link, deleting nothing", async () => {
      const disk = await open();
      const own = await withOwnFolder(disk);
      const folder = join(disk.root, "account");
      await disk.port.makeFolder(disk.root, PRIVATE_FOLDER);
      await disk.port.link(own, folder);
      const before = await disk.namesUnder(own);

      await expect(disk.port.removeFolder(folder)).rejects.toThrow(
        "the folder changed while it was being removed",
      );

      expect(await disk.linkOf(folder)).toBe(own);
      expect(await disk.namesUnder(own)).toStrictEqual(before);
    });

    it("removes nothing, and does not fail, when the folder is missing", async () => {
      const disk = await open();

      await expect(
        disk.port.removeFolder(join(disk.root, "account")),
      ).resolves.toBeUndefined();
    });
  },
);

describe("NodeAccountFolderAdapter", () => {
  it("fails, rather than telling missing, on an entry it cannot read", async () => {
    const base = await mkdtemp(join(tmpdir(), "verdikt accounts "));
    try {
      const loop = join(base, "loop");
      await symlink(loop, loop);
      const port = new NodeAccountFolderAdapter({ root: base });

      await expect(port.entryAt(join(loop, "inside"))).rejects.toThrow("ELOOP");
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("keeps why it stopped a removal as the cause of the refusal", async () => {
    const base = await mkdtemp(join(tmpdir(), "verdikt accounts "));
    try {
      const target = join(base, "target");
      await mkdir(target);
      const folder = join(base, "account");
      await symlink(target, folder);
      const port = new NodeAccountFolderAdapter({ root: base });

      const refusal: unknown = await port
        .removeFolder(folder)
        .catch((error: unknown) => error);

      expect(refusal).toMatchObject({
        message:
          "the folder changed while it was being removed, so the removal stopped",
        cause: expect.objectContaining({ code: expect.any(String) }),
      });
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("removes what an interrupted removal left, and nothing else", async () => {
    const base = await mkdtemp(join(tmpdir(), "verdikt accounts "));
    try {
      await mkdir(join(base, ".removing-one", "inside"), { recursive: true });
      await mkdir(join(base, "account"));
      const port = new NodeAccountFolderAdapter({ root: base });

      await port.removeLeftovers();

      await expect(port.entryAt(join(base, ".removing-one"))).resolves.toBe(
        "missing",
      );
      await expect(port.entryAt(join(base, "account"))).resolves.toBe("folder");
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
