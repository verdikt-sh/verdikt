import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CommandFolderPort } from "@repo/core/modules/command-install/adapters/command-folder/command-folder.port";
import { InMemoryCommandFolderAdapter } from "@repo/core/modules/command-install/adapters/command-folder/in-memory-command-folder.adapter";
import { NodeCommandFolderAdapter } from "@repo/core/modules/command-install/adapters/command-folder/node-command-folder.adapter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const READ_ONLY = 0o555;
const PRIVATE = 0o700;
const EXECUTABLE = 0o755;
const MODE_BITS = 0o777;

interface Place {
  port: CommandFolderPort;
  root: string;
  lock: (folder: string) => Promise<void>;
  close: () => Promise<void>;
}

async function realFolder(): Promise<Place> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-command-folder-"));
  const locked: string[] = [];
  return {
    port: new NodeCommandFolderAdapter(),
    root,
    lock: async (folder) => {
      await mkdir(folder, { recursive: true });
      await chmod(folder, READ_ONLY);
      locked.push(folder);
    },
    close: async () => {
      await Promise.all(locked.map((folder) => chmod(folder, PRIVATE)));
      await rm(root, { recursive: true, force: true });
    },
  };
}

function memoryFolder(): Promise<Place> {
  const port = new InMemoryCommandFolderAdapter();
  return Promise.resolve({
    port,
    root: "/fake/root",
    lock: (folder) => {
      port.readOnly.add(folder);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeCommandFolderAdapter", realFolder],
  ["InMemoryCommandFolderAdapter", memoryFolder],
])("%s keeps the command folder port's contract", (_name, open) => {
  let place: Place;

  beforeEach(async () => {
    place = await open();
  });

  afterEach(async () => {
    await place.close();
  });

  it("writes a launcher, its folder made on the way, and sees it", async () => {
    const file = join(place.root, ".local", "bin", "verdikt");

    await expect(
      place.port.write({ file, text: "one", replaces: false }),
    ).resolves.toBe("written");
    await expect(
      place.port.see([file, join(place.root, "none")]),
    ).resolves.toEqual([{ kind: "text", text: "one" }, null]);
  });

  it("never writes over a file it was not told to replace", async () => {
    const file = join(place.root, "verdikt");
    await place.port.write({ file, text: "one", replaces: false });

    await expect(
      place.port.write({ file, text: "two", replaces: false }),
    ).resolves.toBe("taken");
    await expect(
      place.port.write({ file, text: "three", replaces: true }),
    ).resolves.toBe("written");
    await expect(place.port.see([file])).resolves.toEqual([
      { kind: "text", text: "three" },
    ]);
  });

  it("removes a launcher", async () => {
    const file = join(place.root, "verdikt");
    await place.port.write({ file, text: "one", replaces: false });

    await expect(place.port.remove(file)).resolves.toBe(true);
    await expect(place.port.see([file])).resolves.toEqual([null]);
  });

  it("says a folder it cannot write in", async () => {
    const folder = join(place.root, "locked");
    await place.lock(folder);

    await expect(place.port.isWritable(folder)).resolves.toBe(false);
    await expect(
      place.port.write({
        file: join(folder, "verdikt"),
        text: "one",
        replaces: false,
      }),
    ).resolves.toBe("refused");
  });
});

describe("NodeCommandFolderAdapter", () => {
  let root: string;
  const port = new NodeCommandFolderAdapter();

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-command-folder-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("takes a link, a folder and a large file for something else", async () => {
    await writeFile(join(root, "large"), "x".repeat(20_000));
    await mkdir(join(root, "folder"));
    await symlink("/nowhere", join(root, "link"));

    await expect(
      port.see(["large", "folder", "link"].map((name) => join(root, name))),
    ).resolves.toEqual([
      { kind: "other" },
      { kind: "other" },
      { kind: "other" },
    ]);
  });

  it("leaves one file, which anyone can run", async () => {
    const file = join(root, "verdikt");
    await port.write({ file, text: "one", replaces: false });
    await port.write({ file, text: "two", replaces: false });

    await expect(readdir(root)).resolves.toEqual(["verdikt"]);
    expect((await stat(file)).mode & MODE_BITS).toBe(EXECUTABLE);
  });
});
