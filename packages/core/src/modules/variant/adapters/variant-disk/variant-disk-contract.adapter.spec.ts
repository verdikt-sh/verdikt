import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  stat as statPath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { InMemoryVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/in-memory-variant-disk.adapter";
import {
  cloneCommand,
  NodeVariantDiskAdapter,
} from "@repo/core/modules/variant/adapters/variant-disk/node-variant-disk.adapter";
import type { VariantDiskPort } from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

interface Disk {
  port: VariantDiskPort;
  root: string;
  write: (path: string, text: string) => Promise<void>;
  read: (path: string) => Promise<string | null>;
  close: () => Promise<void>;
}

let processes: RealProcessBed;

beforeAll(async () => {
  processes = await bootRealProcessService();
});

afterAll(async () => {
  await processes.close();
});

async function realDisk(): Promise<Disk> {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-variant-disk-")),
  );
  return {
    port: new NodeVariantDiskAdapter(processes.service),
    root,
    write: async (path, text) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    },
    read: async (path) => {
      try {
        return await readFile(path, "utf8");
      } catch {
        return null;
      }
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryVariantDiskAdapter();
  return Promise.resolve({
    port,
    root: "/fake/worktree",
    write: (path, text) => {
      port.put(path, text);
      return Promise.resolve();
    },
    read: (path) => Promise.resolve(port.read(path)),
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeVariantDiskAdapter", create: realDisk },
  { name: "InMemoryVariantDiskAdapter", create: memoryDisk },
])("$name keeps the variant disk's contract", ({ create }) => {
  let disk: Disk;

  afterEach(async () => {
    await disk.close();
  });

  async function boot(files: Record<string, string> = {}): Promise<string> {
    disk = await create();
    for (const [path, text] of Object.entries(files)) {
      await disk.write(join(disk.root, path), text);
    }
    return disk.root;
  }

  it("clones a folder over an older copy, and a file with its -wal and -shm neighbours", async () => {
    const root = await boot({
      "work/tasks/fix/task.md": "task\n",
      "work/db/dev.sqlite": "db\n",
      "work/db/dev.sqlite-wal": "wal\n",
      "lane/tasks/fix/old.md": "old\n",
    });
    const platform = hostPlatform();

    await expect(
      disk.port.clone({
        from: join(root, "work/tasks/fix"),
        to: join(root, "lane/tasks/fix"),
        platform,
      }),
    ).resolves.toBe(true);
    await expect(
      disk.port.clone({
        from: join(root, "work/db/dev.sqlite"),
        to: join(root, "lane/db/dev.sqlite"),
        platform,
      }),
    ).resolves.toBe(true);
    await expect(
      disk.port.clone({
        from: join(root, "work/missing.sqlite"),
        to: join(root, "lane/missing.sqlite"),
        platform,
      }),
    ).resolves.toBe(true);

    expect(await disk.read(join(root, "lane/tasks/fix/task.md"))).toBe(
      "task\n",
    );
    expect(await disk.read(join(root, "lane/tasks/fix/old.md"))).toBeNull();
    expect(await disk.read(join(root, "lane/db/dev.sqlite"))).toBe("db\n");
    expect(await disk.read(join(root, "lane/db/dev.sqlite-wal"))).toBe("wal\n");
    expect(await disk.read(join(root, "lane/db/dev.sqlite-shm"))).toBeNull();
    expect(await disk.read(join(root, "lane/missing.sqlite"))).toBeNull();
  });

  it("replaces a folder by a copy of another, dropping what the copy does not hold", async () => {
    const root = await boot({
      "tasks/fix/task.md": "task\n",
      "tasks/fix/notes/a.md": "a\n",
      "start/documents/old.md": "old\n",
    });

    expect(
      await disk.port.replace({
        from: join(root, "tasks/fix"),
        to: join(root, "start/documents"),
      }),
    ).toBe(true);

    expect(await disk.read(join(root, "start/documents/task.md"))).toBe(
      "task\n",
    );
    expect(await disk.read(join(root, "start/documents/notes/a.md"))).toBe(
      "a\n",
    );
    expect(await disk.read(join(root, "start/documents/old.md"))).toBeNull();
  });

  it("replaces a single file, and removes the target when the source is absent", async () => {
    const root = await boot({ "state.json": "{}\n", "copy/state.json": "x\n" });

    await disk.port.replace({
      from: join(root, "state.json"),
      to: join(root, "kept/state.json"),
    });
    await disk.port.replace({
      from: join(root, "missing.json"),
      to: join(root, "copy/state.json"),
    });

    expect(await disk.read(join(root, "kept/state.json"))).toBe("{}\n");
    expect(await disk.port.exists(join(root, "copy/state.json"))).toBe(false);
  });

  it("copies one file into a folder it makes, and compares two files", async () => {
    const root = await boot({
      "a.md": "same\n",
      "b.md": "same\n",
      "c.md": "c\n",
    });

    expect(
      await disk.port.copyFile({
        from: join(root, "a.md"),
        to: join(root, "deep/er/a.md"),
      }),
    ).toBe(true);

    expect(await disk.read(join(root, "deep/er/a.md"))).toBe("same\n");
    expect(
      await disk.port.sameFile({
        from: join(root, "a.md"),
        to: join(root, "b.md"),
      }),
    ).toBe(true);
    expect(
      await disk.port.sameFile({
        from: join(root, "a.md"),
        to: join(root, "c.md"),
      }),
    ).toBe(false);
    expect(
      await disk.port.sameFile({
        from: join(root, "a.md"),
        to: join(root, "z.md"),
      }),
    ).toBe(false);
  });

  it("makes an empty folder, and keeps one already there with what it holds", async () => {
    const root = await boot({ "careful/plan.md": "p\n" });

    expect(await disk.port.createFolder(join(root, "fast"))).toBe(true);
    expect(await disk.port.createFolder(join(root, "careful"))).toBe(true);

    expect(await disk.port.exists(join(root, "fast"))).toBe(true);
    expect(await disk.read(join(root, "careful/plan.md"))).toBe("p\n");
  });

  it("writes a file into a folder it makes", async () => {
    const root = await boot();

    expect(
      await disk.port.write({
        path: join(root, "careful/files/src/a.ts"),
        bytes: new TextEncoder().encode("a\n"),
      }),
    ).toBe(true);

    expect(await disk.read(join(root, "careful/files/src/a.ts"))).toBe("a\n");
  });

  it("lists every file under a folder, those of the folders left out aside, and nothing for a missing one", async () => {
    const root = await boot({
      "careful/plan.md": "p\n",
      "careful/charts/deep/a.html": "a\n",
      "careful/files/src/a.ts": "a\n",
      "careful/charts/files/b.html": "b\n",
    });

    expect(await disk.port.files(join(root, "careful"), ["files"])).toEqual([
      "charts/deep/a.html",
      "charts/files/b.html",
      "plan.md",
    ]);
    expect(await disk.port.files(join(root, "nowhere"))).toEqual([]);
  });

  it("lists the folders right inside a folder, and nothing for a missing one", async () => {
    const root = await boot({
      "try/terse/plan.md": "p\n",
      "try/careful/files/a.ts": "a\n",
      "try/notes.txt": "n\n",
    });

    expect(await disk.port.folders(join(root, "try"))).toEqual([
      "careful",
      "terse",
    ]);
    expect(await disk.port.folders(join(root, "nowhere"))).toEqual([]);
  });

  it("removes a folder with all it holds, and keeps git out of a folder", async () => {
    const root = await boot({ "careful/files/a.ts": "a\n" });

    expect(await disk.port.remove(join(root, "careful/files"))).toBe(true);
    expect(await disk.port.ignoreAll(join(root, ".verdikt/runs"))).toBe(true);

    expect(await disk.port.exists(join(root, "careful/files"))).toBe(false);
    expect(await disk.port.exists(join(root, "careful/files/a.ts"))).toBe(
      false,
    );
    expect(await disk.read(join(root, ".verdikt/runs/.gitignore"))).toBe("*\n");
    expect(await disk.port.exists(join(root, ".verdikt/runs"))).toBe(true);
  });

  it("reads a file's bytes, its size and when it changed, and nothing for a folder or a missing file", async () => {
    const root = await boot({ "careful/plan.md": "the plan\n" });

    const bytes = await disk.port.bytesOf(join(root, "careful/plan.md"));
    const stat = await disk.port.statOf(join(root, "careful/plan.md"));

    expect(new TextDecoder().decode(bytes ?? new Uint8Array())).toBe(
      "the plan\n",
    );
    expect(stat?.bytes).toBe(9);
    expect(Number.isNaN(Date.parse(stat?.at ?? ""))).toBe(false);
    expect(await disk.port.bytesOf(join(root, "careful/none.md"))).toBeNull();
    expect(await disk.port.statOf(join(root, "careful/none.md"))).toBeNull();
    expect(await disk.port.statOf(join(root, "careful"))).toBeNull();
  });
});

describe("NodeVariantDiskAdapter replacing a folder", () => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await realDisk();
    await disk.write(join(disk.root, "start/task.md"), "start\n");
  });

  afterEach(async () => {
    await disk.close();
  });

  it("keeps the folder itself, so that what watches it goes on hearing its changes", async () => {
    const folder = join(disk.root, "tasks/fix");
    await disk.write(join(folder, "old/plan.md"), "old\n");
    const before = await statPath(folder);

    await expect(
      disk.port.replace({ from: join(disk.root, "start"), to: folder }),
    ).resolves.toBe(true);

    expect((await statPath(folder)).ino).toBe(before.ino);
    expect(await disk.port.files(folder)).toEqual(["task.md"]);
    expect(await disk.port.exists(join(folder, "old"))).toBe(false);
  });

  it("replaces a link to a folder, and leaves what the link leads to", async () => {
    const elsewhere = join(disk.root, "elsewhere");
    await disk.write(join(elsewhere, "mine.md"), "mine\n");
    const link = join(disk.root, "link");
    await symlink(elsewhere, link);

    await expect(
      disk.port.replace({ from: join(disk.root, "start"), to: link }),
    ).resolves.toBe(true);

    expect(await disk.port.files(link)).toEqual(["task.md"]);
    expect(await disk.port.files(elsewhere)).toEqual(["mine.md"]);
  });

  it("replaces a folder by a file", async () => {
    const target = join(disk.root, "state");
    await disk.write(join(target, "a.json"), "{}\n");

    await expect(
      disk.port.replace({ from: join(disk.root, "start/task.md"), to: target }),
    ).resolves.toBe(true);

    expect(await disk.read(target)).toBe("start\n");
  });
});

describe("NodeVariantDiskAdapter copying a file", () => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await realDisk();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("copies a file whose name is as long as a name may be, over the one there, and leaves nothing beside it", async () => {
    const name = `${"r".repeat(252)}.md`;
    await disk.write(join(disk.root, "from", name), "new\n");
    await disk.write(join(disk.root, "to", name), "old\n");

    await expect(
      disk.port.copyFile({
        from: join(disk.root, "from", name),
        to: join(disk.root, "to", name),
      }),
    ).resolves.toBe(true);

    expect(await disk.read(join(disk.root, "to", name))).toBe("new\n");
    expect(await readdir(join(disk.root, "to"))).toEqual([name]);
  });

  it("leaves nothing behind when the file cannot be copied", async () => {
    await mkdir(join(disk.root, "to"));

    await expect(
      disk.port.copyFile({
        from: join(disk.root, "missing.md"),
        to: join(disk.root, "to/missing.md"),
      }),
    ).resolves.toBe(false);

    expect(await readdir(join(disk.root, "to"))).toEqual([]);
  });

  it("lists and copies a link as a link, and tells two links apart by where they lead", async () => {
    await disk.write(join(disk.root, "from/plan.md"), "p\n");
    await symlink("plan.md", join(disk.root, "from/latest.md"));
    await symlink("nowhere.md", join(disk.root, "from/broken.md"));
    const link = join(disk.root, "to/broken.md");

    await disk.port.copyFile({
      from: join(disk.root, "from/broken.md"),
      to: link,
    });

    expect(await disk.port.files(join(disk.root, "from"))).toEqual([
      "broken.md",
      "latest.md",
      "plan.md",
    ]);
    expect(await readlink(link)).toBe("nowhere.md");
    expect(await disk.port.exists(link)).toBe(true);
    await expect(
      disk.port.sameFile({ from: join(disk.root, "from/broken.md"), to: link }),
    ).resolves.toBe(true);
    await expect(
      disk.port.sameFile({ from: join(disk.root, "from/latest.md"), to: link }),
    ).resolves.toBe(false);
  });

  it("copies the links of a folder as they are, so the copy tells no change", async () => {
    await disk.write(join(disk.root, "from/plan.md"), "p\n");
    await symlink("plan.md", join(disk.root, "from/latest.md"));

    await disk.port.replace({
      from: join(disk.root, "from"),
      to: join(disk.root, "deep/er/to"),
    });

    expect(await readlink(join(disk.root, "deep/er/to/latest.md"))).toBe(
      "plan.md",
    );
  });
});

describe("cloneCommand", () => {
  it("clones with clonefile on macOS and with a reflink when it can on Linux", () => {
    expect(cloneCommand({ from: "/a", to: "/b", platform: "darwin" })).toEqual([
      "-c",
      "-R",
      "/a",
      "/b",
    ]);
    expect(cloneCommand({ from: "/a", to: "/b", platform: "linux" })).toEqual([
      "--reflink=auto",
      "-R",
      "/a",
      "/b",
    ]);
  });
});
