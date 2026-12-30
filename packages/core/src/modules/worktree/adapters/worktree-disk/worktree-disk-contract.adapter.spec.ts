import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  IN_MEMORY_HOME,
  InMemoryWorktreeDiskAdapter,
} from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-worktree-disk.adapter";
import { NodeWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/node-worktree-disk.adapter";
import {
  TASK_FOLDER_OUTSIDE,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: WorktreeDiskPort;
  root: string;
  home: string;
  makeFolder: (path: string) => Promise<void>;
  makeFile: (path: string) => Promise<void>;
  write: (file: { path: string; content: string; at: Date }) => Promise<void>;
  writeBytes: (file: {
    path: string;
    bytes: Uint8Array;
    at: Date;
  }) => Promise<void>;
  read: (path: string) => Promise<string | null>;
  lock: (path: string) => Promise<void>;
  makeReadOnly: (path: string) => Promise<void>;
  link: (path: string, target: string) => Promise<void>;
  real: (path: string) => Promise<string>;
  close: () => Promise<void>;
}

const RUNS_AS_ROOT = process.getuid?.() === 0;
const KEPT_DOCUMENTS = {
  keptDocuments: join(process.env.HOME ?? tmpdir(), "archived-documents"),
};

async function realDisk(): Promise<Disk> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-disk-")));
  const locked: string[] = [];
  return {
    port: new NodeWorktreeDiskAdapter(KEPT_DOCUMENTS),
    root,
    home: process.env.HOME ?? "",
    makeFolder: async (path) => {
      await mkdir(path, { recursive: true });
    },
    makeFile: async (path) => {
      await writeFile(path, "");
    },
    write: async ({ path, content, at }) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
      await utimes(path, at, at);
    },
    writeBytes: async ({ path, bytes, at }) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
      await utimes(path, at, at);
    },
    read: (path) => readFile(path, "utf8").catch(() => null),
    lock: async (path) => {
      locked.push(path);
      await chmod(path, 0o000);
    },
    makeReadOnly: async (path) => {
      locked.push(path);
      await chmod(path, 0o555);
    },
    link: async (path, target) => {
      await mkdir(dirname(path), { recursive: true });
      await symlink(target, path);
    },
    real: (path) => realpath(path),
    close: async () => {
      for (const path of locked) {
        await chmod(path, 0o700);
      }
      await rm(root, { recursive: true, force: true });
    },
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryWorktreeDiskAdapter();
  return Promise.resolve({
    port,
    root: "/fake/disk",
    home: IN_MEMORY_HOME,
    makeFolder: (path) => {
      port.makeFolder(path);
      return Promise.resolve();
    },
    makeFile: (path) => {
      port.writeFile({ path, content: "" });
      return Promise.resolve();
    },
    write: ({ path, content, at }) => {
      port.writeFile({ path, content, at });
      return Promise.resolve();
    },
    writeBytes: ({ path, bytes, at }) => {
      port.writeBytes({ path, bytes, at });
      return Promise.resolve();
    },
    read: (path) => Promise.resolve(port.files.get(path) ?? null),
    lock: (path) => {
      port.lock(path);
      return Promise.resolve();
    },
    makeReadOnly: (path) => {
      port.makeReadOnly(path);
      return Promise.resolve();
    },
    link: (path, target) => {
      port.link(path, target);
      return Promise.resolve();
    },
    real: (path) => Promise.resolve(path),
    close: () => Promise.resolve(),
  });
}

const DOCUMENT_NAME = /\.(?:md|html)$/i;

function folderOf(worktree: string): string {
  return join(worktree, ".verdikt", "tasks", "fix");
}

describe.each([
  ["NodeWorktreeDiskAdapter", realDisk],
  ["InMemoryWorktreeDiskAdapter", memoryDisk],
])("%s", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("keeps worktrees under Verdikt/worktrees in the home folder", () => {
    expect(disk.port.worktreesFolder()).toBe(
      join(disk.home, "Verdikt", "worktrees"),
    );
  });

  it("knows the name of the user on this device", () => {
    expect(disk.port.osUserName()).toEqual(expect.any(String));
  });

  it("lists the folders of a folder, and none of a folder that does not exist", async () => {
    await disk.makeFolder(join(disk.root, "platform", "fix"));
    await disk.makeFolder(join(disk.root, "platform", "docs", "deep"));
    await disk.makeFile(join(disk.root, "platform", "notes.txt"));

    await expect(
      disk.port.folders(join(disk.root, "platform")),
    ).resolves.toEqual(expect.arrayContaining(["fix", "docs"]));
    expect(await disk.port.folders(join(disk.root, "platform"))).toHaveLength(
      2,
    );
    await expect(
      disk.port.folders(join(disk.root, "nowhere")),
    ).resolves.toEqual([]);
  });

  it("removes a lane's folder and all it holds, and finds nothing to remove where nothing is", async () => {
    const taskWorktree = join(disk.root, "platform");
    const lane = join(disk.root, "platform.lanes", "0190a3c2", "parts-api");
    await disk.makeFolder(join(lane, "src"));
    await disk.makeFile(join(lane, "src", "app.ts"));
    await disk.makeFile(join(disk.root, "platform.lanes", "kept.txt"));

    await expect(
      disk.port.removeLaneFolder({ taskWorktree, path: lane }),
    ).resolves.toBe("removed");
    await expect(
      disk.port.removeLaneFolder({ taskWorktree, path: lane }),
    ).resolves.toBe("removed");

    await expect(disk.port.presence(lane)).resolves.toBe("missing");
    await expect(
      disk.port.presence(join(disk.root, "platform.lanes", "kept.txt")),
    ).resolves.toBe("present");
  });

  it("removes a folder only once nothing is left in it", async () => {
    const lanes = join(disk.root, "platform.lanes");
    await disk.makeFolder(join(lanes, "0190a3c2"));

    await expect(disk.port.removeFolderIfEmpty(lanes)).resolves.toBe(false);
    await expect(
      disk.port.removeFolderIfEmpty(join(lanes, "0190a3c2")),
    ).resolves.toBe(true);
    await disk.makeFile(join(lanes, "kept.txt"));
    await expect(disk.port.removeFolderIfEmpty(lanes)).resolves.toBe(false);
    await expect(disk.port.presence(join(lanes, "kept.txt"))).resolves.toBe(
      "present",
    );
    await expect(
      disk.port.removeFolderIfEmpty(join(disk.root, "nowhere")),
    ).resolves.toBe(false);
  });

  it("refuses to remove a folder that is not strictly under its task's lanes folder, through `..` or a symlink", async () => {
    const taskWorktree = join(disk.root, "platform");
    const lanes = join(disk.root, "platform.lanes");
    await disk.makeFolder(join(taskWorktree, "src"));
    await disk.makeFile(join(taskWorktree, "src", "app.ts"));
    await disk.makeFolder(join(lanes, "0190a3c2"));
    await disk.link(join(lanes, "0190a3c2", "parts-api"), taskWorktree);
    const refused = [
      taskWorktree,
      lanes,
      join(disk.root, "platform.lanes-other", "0190a3c2", "parts-api"),
      `${lanes}/0190a3c2/../../platform/src`,
      `${lanes}/0190a3c2/parts-ui/..`,
      join(lanes, "0190a3c2", "parts-api"),
      join(lanes, "0190a3c2", "parts-api", "src"),
      "platform.lanes/0190a3c2/parts-ui",
    ];

    for (const path of refused) {
      await expect(
        disk.port.removeLaneFolder({ taskWorktree, path }),
      ).resolves.toBe("refused");
    }

    await expect(
      disk.port.presence(join(taskWorktree, "src", "app.ts")),
    ).resolves.toBe("present");
  });

  it("writes task.md with the prompt as it is, and a .gitignore that hides the tasks folder", async () => {
    const worktree = join(disk.root, "fix");
    await disk.makeFolder(worktree);

    await disk.port.writeTaskFile({
      worktree,
      slug: "fix",
      prompt: "Fix the login\n\nIt fails on Safari.",
    });

    await expect(
      disk.read(join(worktree, ".verdikt", "tasks", "fix", "task.md")),
    ).resolves.toBe("Fix the login\n\nIt fails on Safari.");
    await expect(
      disk.read(join(worktree, ".verdikt", "tasks", ".gitignore")),
    ).resolves.toBe("*\n");
  });

  it("keeps a .gitignore the tasks folder already has", async () => {
    const worktree = join(disk.root, "fix");
    const tasks = join(worktree, ".verdikt", "tasks");
    await disk.makeFolder(tasks);
    await disk.port.writeTaskFile({ worktree, slug: "one", prompt: "One" });
    await disk.port.writeTaskFile({ worktree, slug: "two", prompt: "Two" });

    await expect(disk.read(join(tasks, ".gitignore"))).resolves.toBe("*\n");
    await expect(disk.read(join(tasks, "two", "task.md"))).resolves.toBe("Two");
  });

  it("writes back a missing task file and the tasks folder's .gitignore", async () => {
    const worktree = join(disk.root, "fix");
    await disk.makeFolder(worktree);

    await expect(
      disk.port.restoreTaskFile({ worktree, slug: "fix", prompt: "Fix it" }),
    ).resolves.toBe(true);

    await expect(
      disk.read(join(worktree, ".verdikt", "tasks", "fix", "task.md")),
    ).resolves.toBe("Fix it");
    await expect(
      disk.read(join(worktree, ".verdikt", "tasks", ".gitignore")),
    ).resolves.toBe("*\n");
  });

  it("never writes over a task file that is already there", async () => {
    const worktree = join(disk.root, "fix");
    await disk.makeFolder(worktree);
    await disk.port.writeTaskFile({ worktree, slug: "fix", prompt: "Edited" });

    await expect(
      disk.port.restoreTaskFile({ worktree, slug: "fix", prompt: "Fix it" }),
    ).resolves.toBe(false);

    await expect(
      disk.read(join(worktree, ".verdikt", "tasks", "fix", "task.md")),
    ).resolves.toBe("Edited");
  });

  describe("a task folder that a symbolic link takes out of the worktree", () => {
    const AT = new Date("2026-11-10T08:00:00.000Z");

    let worktree: string;
    let outside: string;

    beforeEach(async () => {
      worktree = join(disk.root, "fix");
      outside = join(disk.root, "outside");
      await disk.makeFolder(worktree);
      await disk.makeFolder(outside);
    });

    it.each([".verdikt", ".verdikt/tasks", ".verdikt/tasks/fix"])(
      "gets no task file through a link at %s",
      async (link) => {
        await disk.link(join(worktree, link), outside);
        const file = { worktree, slug: "fix", prompt: "Fix it" };

        await expect(disk.port.writeTaskFile(file)).rejects.toThrow(
          TASK_FOLDER_OUTSIDE,
        );
        await expect(disk.port.restoreTaskFile(file)).rejects.toThrow(
          TASK_FOLDER_OUTSIDE,
        );

        for (const path of [
          "task.md",
          "fix/task.md",
          "tasks/fix/task.md",
          ".gitignore",
          "tasks/.gitignore",
        ]) {
          await expect(disk.read(join(outside, path))).resolves.toBeNull();
        }
      },
    );

    it("never writes over the file a linked task.md leads to", async () => {
      const mine = join(outside, "mine.md");
      await disk.write({ path: mine, content: "mine", at: AT });
      await disk.link(join(folderOf(worktree), "task.md"), mine);
      const file = { worktree, slug: "fix", prompt: "Fix it" };

      await expect(disk.port.writeTaskFile(file)).rejects.toThrow(
        TASK_FOLDER_OUTSIDE,
      );
      await expect(disk.port.restoreTaskFile(file)).resolves.toBe(false);

      await expect(disk.read(mine)).resolves.toBe("mine");
    });

    it("never makes the file a linked task.md leads to", async () => {
      const mine = join(outside, "mine.md");
      await disk.link(join(folderOf(worktree), "task.md"), mine);

      await expect(
        disk.port.writeTaskFile({ worktree, slug: "fix", prompt: "Fix it" }),
      ).rejects.toThrow(TASK_FOLDER_OUTSIDE);

      await expect(disk.read(mine)).resolves.toBeNull();
    });

    it("lists no file, names none and deletes none", async () => {
      const draft = join(outside, "fix", "draft.md");
      await disk.write({ path: draft, content: "mine", at: AT });
      await disk.link(join(worktree, ".verdikt", "tasks"), outside);

      await expect(filesOf(worktree)).resolves.toEqual([]);
      await expect(
        disk.port.taskFolderNames({ worktree, slug: "fix" }),
      ).resolves.toEqual([]);
      await expect(
        disk.port.deleteTaskFile({ worktree, slug: "fix", name: "draft.md" }),
      ).resolves.toBe("missing");

      await expect(disk.read(draft)).resolves.toBe("mine");
    });

    it("neither reads, names nor deletes what a linked variants folder leads to", async () => {
      const draft = join(outside, "one", "draft.md");
      await disk.write({ path: draft, content: "mine", at: AT });
      await disk.write({
        path: join(folderOf(worktree), "plan.md"),
        content: "Plan",
        at: AT,
      });
      await disk.link(join(folderOf(worktree), "variants"), outside);

      await expect(filesOf(worktree)).resolves.toMatchObject([
        { name: "plan.md" },
      ]);
      await expect(
        disk.port.taskFolderNames({ worktree, slug: "fix" }),
      ).resolves.toEqual(["plan.md"]);
      await expect(
        disk.port.deleteTaskFile({
          worktree,
          slug: "fix",
          name: "variants/one/draft.md",
        }),
      ).resolves.toBe("missing");

      await expect(disk.read(draft)).resolves.toBe("mine");
    });
  });

  it.each([
    [".verdikt", "tasks/fix"],
    [".verdikt/tasks", "fix"],
    [".verdikt/tasks/fix", ""],
  ])(
    "writes, lists and deletes through a link at %s that stays in the worktree",
    async (link, below) => {
      const worktree = join(disk.root, "fix");
      const kept = join(worktree, "docs", "kept");
      await disk.makeFolder(kept);
      await disk.link(join(worktree, link), kept);
      const file = { worktree, slug: "fix", prompt: "Fix it" };

      await expect(disk.port.restoreTaskFile(file)).resolves.toBe(true);
      await disk.port.writeTaskFile({ ...file, prompt: "Fix it now" });
      await expect(disk.port.restoreTaskFile(file)).resolves.toBe(false);

      await expect(disk.read(join(kept, below, "task.md"))).resolves.toBe(
        "Fix it now",
      );
      await expect(filesOf(worktree)).resolves.toMatchObject([
        { name: "task.md", head: "Fix it now" },
      ]);
      await expect(
        disk.port.taskFolderNames({ worktree, slug: "fix" }),
      ).resolves.toEqual(["task.md"]);
      await expect(
        disk.port.deleteTaskFile({ worktree, slug: "fix", name: "task.md" }),
      ).resolves.toBe("deleted");
    },
  );

  it("writes, lists and deletes in a worktree whose own path goes through a symbolic link", async () => {
    await disk.makeFolder(join(disk.root, "real", "fix"));
    await disk.link(join(disk.root, "home"), join(disk.root, "real"));
    const worktree = join(disk.root, "home", "fix");
    const file = { worktree, slug: "fix", prompt: "Fix it" };

    await disk.port.writeTaskFile(file);

    await expect(disk.port.restoreTaskFile(file)).resolves.toBe(false);
    await expect(filesOf(worktree)).resolves.toMatchObject([
      { name: "task.md", head: "Fix it" },
    ]);
    await expect(
      disk.port.deleteTaskFile({ worktree, slug: "fix", name: "task.md" }),
    ).resolves.toBe("deleted");
  });

  function filesOf(worktree: string, headBytes = 4096) {
    return disk.port.readTaskFolder({
      worktree,
      slug: "fix",
      keep: (name) => DOCUMENT_NAME.test(name),
      headBytes,
    });
  }

  describe("the heads of a task folder's files", () => {
    const AT = new Date("2026-11-10T08:00:00.000Z");

    it("lists the files it is asked to keep, and no folder", async () => {
      const worktree = join(disk.root, "fix");
      const folder = folderOf(worktree);
      for (const name of [
        "task.md",
        "plan.MD",
        "page.Html",
        "notes.txt",
        "md",
      ]) {
        await disk.write({ path: join(folder, name), content: name, at: AT });
      }
      await disk.write({
        path: join(folder, "deep", "inside.md"),
        content: "inside",
        at: AT,
      });
      await disk.makeFolder(join(folder, "folder.md"));

      const files = await filesOf(worktree);

      expect(files.map((file) => file.name)).toEqual([
        "page.Html",
        "plan.MD",
        "task.md",
      ]);
    });

    it("lists the files of each variants/<label>/ folder too, and nothing deeper or in another subfolder", async () => {
      const worktree = join(disk.root, "fix");
      const folder = folderOf(worktree);
      for (const path of [
        "plan.md",
        "variants/terse/plan.md",
        "variants/terse/deep/inside.md",
        "variants/plan.md",
        "drafts/terse/plan.md",
      ]) {
        await disk.write({ path: join(folder, path), content: path, at: AT });
      }

      const files = await filesOf(worktree);
      const names = await disk.port.taskFolderNames({ worktree, slug: "fix" });

      expect(files.map((file) => file.name)).toEqual([
        "plan.md",
        "variants/terse/plan.md",
      ]);
      expect(names.toSorted()).toEqual(["plan.md", "variants/terse/plan.md"]);
    });

    it("reads the head of each file only, without cutting a character in two", async () => {
      const worktree = join(disk.root, "fix");
      await disk.write({
        path: join(folderOf(worktree), "plan.md"),
        content: "# Plan\n\nLong enough",
        at: AT,
      });
      await disk.write({
        path: join(folderOf(worktree), "notes.md"),
        content: "éé",
        at: AT,
      });

      const files = await filesOf(worktree, 3);

      expect(files.map((file) => file.head)).toEqual(["é", "# P"]);
    });

    it("says when each file was last written", async () => {
      const worktree = join(disk.root, "fix");
      const later = new Date("2026-11-12T09:30:00.000Z");
      await disk.write({
        path: join(folderOf(worktree), "task.md"),
        content: "Fix the login",
        at: AT,
      });
      await disk.write({
        path: join(folderOf(worktree), "plan.md"),
        content: "# Plan",
        at: later,
      });

      await expect(filesOf(worktree)).resolves.toEqual([
        { name: "plan.md", head: "# Plan", modifiedAt: later },
        { name: "task.md", head: "Fix the login", modifiedAt: AT },
      ]);
    });

    it("reads many files", async () => {
      const worktree = join(disk.root, "fix");
      const names = Array.from(
        { length: 40 },
        (_, index) => `note-${String(index).padStart(2, "0")}.md`,
      );
      for (const name of names) {
        await disk.write({
          path: join(folderOf(worktree), name),
          content: name,
          at: AT,
        });
      }

      const files = await filesOf(worktree);

      expect(files.map((file) => file.name)).toEqual(names);
    });

    it("finds no file in a task folder that does not exist", async () => {
      await expect(filesOf(join(disk.root, "nowhere"))).resolves.toEqual([]);
    });
  });

  describe("the names of a task folder's files", () => {
    const AT = new Date("2026-11-10T08:00:00.000Z");

    it("names every file, one it cannot read too, and no folder", async () => {
      const worktree = join(disk.root, "fix");
      const folder = folderOf(worktree);
      for (const name of ["task.md", "page.Html", "notes.txt", "locked.md"]) {
        await disk.write({ path: join(folder, name), content: name, at: AT });
      }
      await disk.write({
        path: join(folder, "deep", "inside.md"),
        content: "inside",
        at: AT,
      });
      await disk.makeFolder(join(folder, "folder.md"));
      await disk.lock(join(folder, "locked.md"));

      const names = await disk.port.taskFolderNames({ worktree, slug: "fix" });

      expect(names.toSorted()).toEqual([
        "locked.md",
        "notes.txt",
        "page.Html",
        "task.md",
      ]);
    });

    it("names nothing in a task folder that does not exist", async () => {
      await expect(
        disk.port.taskFolderNames({
          worktree: join(disk.root, "nowhere"),
          slug: "fix",
        }),
      ).resolves.toEqual([]);
    });

    it("fails on a task folder it cannot read, rather than name nothing", async () => {
      const worktree = join(disk.root, "fix");
      const folder = folderOf(worktree);
      await disk.write({ path: join(folder, "task.md"), content: "", at: AT });
      await disk.lock(folder);

      await expect(
        disk.port.taskFolderNames({ worktree, slug: "fix" }),
      ).rejects.toBeInstanceOf(Error);
    });
  });

  describe("deleting a file of a task folder", () => {
    const AT = new Date("2026-11-10T08:00:00.000Z");

    it("deletes the file and leaves the others", async () => {
      const worktree = join(disk.root, "fix");
      const folder = folderOf(worktree);
      for (const name of ["task.md", "draft.md"]) {
        await disk.write({ path: join(folder, name), content: name, at: AT });
      }

      const deleted = await disk.port.deleteTaskFile({
        worktree,
        slug: "fix",
        name: "draft.md",
      });

      expect(deleted).toBe("deleted");
      await expect(disk.read(join(folder, "draft.md"))).resolves.toBeNull();
      await expect(disk.read(join(folder, "task.md"))).resolves.toBe("task.md");
    });

    it("deletes nothing that is missing or a folder", async () => {
      const worktree = join(disk.root, "fix");
      const folder = folderOf(worktree);
      await disk.write({ path: join(folder, "task.md"), content: "", at: AT });
      await disk.makeFolder(join(folder, "folder.md"));

      const deleted = await Promise.all(
        ["gone.md", "folder.md"].map((name) =>
          disk.port.deleteTaskFile({ worktree, slug: "fix", name }),
        ),
      );

      expect(deleted).toEqual(["missing", "missing"]);
      await expect(
        disk.port.taskFolderNames({ worktree, slug: "fix" }),
      ).resolves.toEqual(["task.md"]);
    });

    it.skipIf(RUNS_AS_ROOT)(
      "deletes nothing from a read-only task folder, and says so",
      async () => {
        const worktree = join(disk.root, "fix");
        const folder = folderOf(worktree);
        await disk.write({
          path: join(folder, "plan.md"),
          content: "plan",
          at: AT,
        });
        await disk.makeReadOnly(folder);

        const deleted = await disk.port.deleteTaskFile({
          worktree,
          slug: "fix",
          name: "plan.md",
        });

        expect(deleted).toBe("read-only");
        await expect(disk.read(join(folder, "plan.md"))).resolves.toBe("plan");
      },
    );
  });

  describe("a file of the worktree", () => {
    const AT = new Date("2026-11-10T08:00:00.000Z");
    const BYTES = new Uint8Array([0x23, 0x20, 0xc3, 0xa9, 0x00, 0xff]);

    let worktree: string;

    beforeEach(() => {
      worktree = join(disk.root, "wt");
    });

    function read(path: string, maxBytes = 1024) {
      return disk.port.readFile({
        worktree,
        path,
        maxBytes,
        sniffBytes: 3,
      });
    }

    it("is read whole, with its size and when it was last written", async () => {
      await disk.writeBytes({
        path: join(worktree, "src", "logo.bin"),
        bytes: BYTES,
        at: AT,
      });

      await expect(read("src/logo.bin")).resolves.toEqual({
        size: 6,
        modifiedAt: AT,
        bytes: BYTES,
        complete: true,
      });
    });

    it("is read up to its first bytes only when it is larger than the cap", async () => {
      await disk.writeBytes({
        path: join(worktree, "big.bin"),
        bytes: BYTES,
        at: AT,
      });

      await expect(read("big.bin", 5)).resolves.toEqual({
        size: 6,
        modifiedAt: AT,
        bytes: BYTES.subarray(0, 3),
        complete: false,
      });
      await expect(read("big.bin", 6)).resolves.toMatchObject({
        complete: true,
      });
    });

    it("is none for a folder, a file that does not exist, or a worktree that does not", async () => {
      await disk.makeFolder(join(worktree, "src"));
      await disk.write({
        path: join(worktree, "src", "app.ts"),
        content: "x",
        at: AT,
      });

      await expect(read("src")).resolves.toBeNull();
      await expect(read("src/gone.ts")).resolves.toBeNull();
      await expect(read("src/app.ts/inside")).resolves.toBeNull();
      await expect(
        disk.port.readFile({
          worktree: join(disk.root, "nowhere"),
          path: "src/app.ts",
          maxBytes: 1024,
          sniffBytes: 3,
        }),
      ).resolves.toBeNull();
    });

    it("gives the first bytes of each file asked for, in the order asked, and none for what is not a file", async () => {
      await disk.writeBytes({
        path: join(worktree, "a.bin"),
        bytes: BYTES,
        at: AT,
      });
      await disk.write({
        path: join(worktree, "src", "b.ts"),
        content: "ab",
        at: AT,
      });
      const paths = Array.from({ length: 20 }, (_, index) =>
        index % 2 === 0 ? "a.bin" : `gone-${String(index)}.ts`,
      );

      const heads = await disk.port.probeFiles({
        worktree,
        paths: ["src/b.ts", "src", ...paths],
        sniffBytes: 3,
      });

      expect(heads).toEqual([
        new TextEncoder().encode("ab"),
        null,
        ...paths.map((path) =>
          path === "a.bin" ? BYTES.subarray(0, 3) : null,
        ),
      ]);
    });

    it("resolves a folder to where it is on the disk, and nothing else", async () => {
      await disk.write({
        path: join(worktree, ".verdikt", "tasks", "fix", "task.md"),
        content: "x",
        at: AT,
      });

      await expect(
        disk.port.resolveFolder({ worktree, path: ".verdikt/tasks/fix" }),
      ).resolves.toBe(join(worktree, ".verdikt", "tasks", "fix"));
      await expect(
        disk.port.resolveFolder({
          worktree,
          path: ".verdikt/tasks/fix/task.md",
        }),
      ).resolves.toBeNull();
      await expect(
        disk.port.resolveFolder({ worktree, path: ".verdikt/tasks/gone" }),
      ).resolves.toBeNull();
      await expect(
        disk.port.resolveFolder({ worktree, path: "../outside" }),
      ).resolves.toBeNull();
    });

    it("reads a name that starts with two dots, which does not lead out", async () => {
      await disk.write({
        path: join(worktree, "..foo", "a.md"),
        content: "dots",
        at: AT,
      });

      await expect(read("..foo/a.md")).resolves.toMatchObject({ size: 4 });
    });

    it.skipIf(RUNS_AS_ROOT)(
      "is none for a file or a folder the user may not read, without failing the others",
      async () => {
        await disk.write({
          path: join(worktree, "a.md"),
          content: "a",
          at: AT,
        });
        await disk.write({
          path: join(worktree, "locked.md"),
          content: "locked",
          at: AT,
        });
        await disk.write({
          path: join(worktree, "closed", "b.md"),
          content: "b",
          at: AT,
        });
        await disk.lock(join(worktree, "locked.md"));
        await disk.lock(join(worktree, "closed"));

        await expect(read("locked.md")).resolves.toBeNull();
        await expect(read("closed/b.md")).resolves.toBeNull();
        await expect(
          disk.port.probeFiles({
            worktree,
            paths: ["locked.md", "closed/b.md", "a.md"],
            sniffBytes: 3,
          }),
        ).resolves.toEqual([null, null, new TextEncoder().encode("a")]);
      },
    );
  });
});

describe("NodeWorktreeDiskAdapter, on the heads of a task folder's files", () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-disk-")));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("leaves out symbolic links, to a file or a folder", async () => {
    const folder = join(root, "fix", ".verdikt", "tasks", "fix");
    await mkdir(join(folder, "real"), { recursive: true });
    await writeFile(join(folder, "task.md"), "Fix the login");
    await writeFile(join(root, "secret.md"), "secret");
    await symlink(join(root, "secret.md"), join(folder, "linked.md"));
    await symlink(join(folder, "real"), join(folder, "folder.md"));

    const files = await new NodeWorktreeDiskAdapter(
      KEPT_DOCUMENTS,
    ).readTaskFolder({
      worktree: join(root, "fix"),
      slug: "fix",
      keep: () => true,
      headBytes: 4096,
    });

    expect(files.map((file) => file.name)).toEqual(["task.md"]);
  });

  it("deletes a symbolic link to a file, never the file it leads to", async () => {
    const folder = join(root, "fix", ".verdikt", "tasks", "fix");
    await mkdir(folder, { recursive: true });
    await writeFile(join(root, "secret.md"), "secret");
    await symlink(join(root, "secret.md"), join(folder, "linked.md"));

    const deleted = await new NodeWorktreeDiskAdapter(
      KEPT_DOCUMENTS,
    ).deleteTaskFile({
      worktree: join(root, "fix"),
      slug: "fix",
      name: "linked.md",
    });

    expect(deleted).toBe("missing");
    await expect(readFile(join(root, "secret.md"), "utf8")).resolves.toBe(
      "secret",
    );
  });
});

describe("NodeWorktreeDiskAdapter, on the links of a worktree", () => {
  let root: string;
  let worktree: string;
  const disk = new NodeWorktreeDiskAdapter(KEPT_DOCUMENTS);

  function read(path: string) {
    return disk.readFile({ worktree, path, maxBytes: 1024, sniffBytes: 8 });
  }

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-disk-")));
    worktree = join(root, "wt");
    await mkdir(join(worktree, "src"), { recursive: true });
    await writeFile(join(worktree, "src", "app.ts"), "inside");
    await writeFile(join(root, "secret.md"), "secret");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("follows a link that stays in the worktree", async () => {
    await symlink(join(worktree, "src", "app.ts"), join(worktree, "app.ts"));
    await symlink(join(worktree, "src"), join(worktree, "code"));

    await expect(read("app.ts")).resolves.toMatchObject({
      bytes: new TextEncoder().encode("inside"),
    });
    await expect(read("code/app.ts")).resolves.toMatchObject({ size: 6 });
  });

  it("refuses a link to a file outside the worktree, or to a folder above it", async () => {
    await symlink(join(root, "secret.md"), join(worktree, "secret.md"));
    await symlink(root, join(worktree, "up"));

    await expect(read("secret.md")).resolves.toBeNull();
    await expect(read("up/secret.md")).resolves.toBeNull();
    await expect(
      disk.probeFiles({
        worktree,
        paths: ["secret.md", "up/secret.md", "src/app.ts"],
        sniffBytes: 8,
      }),
    ).resolves.toEqual([null, null, new TextEncoder().encode("inside")]);
  });

  it("resolves a folder through a link inside the worktree, and none through a link that leaves it", async () => {
    await symlink(join(worktree, "src"), join(worktree, "code"));
    await symlink(root, join(worktree, "up"));

    await expect(disk.resolveFolder({ worktree, path: "code" })).resolves.toBe(
      join(worktree, "src"),
    );
    await expect(
      disk.resolveFolder({ worktree, path: "up" }),
    ).resolves.toBeNull();
  });

  it("does not wait on a FIFO no one writes to", async () => {
    spawnSync("mkfifo", [join(worktree, "pipe")]);

    await expect(read("pipe")).resolves.toBeNull();
  });

  it("reads and gives no bytes for a socket it cannot open, without failing the others", async () => {
    const socket = createServer();
    await new Promise<void>((resolve) => {
      socket.listen(join(worktree, "app.sock"), resolve);
    });

    try {
      await expect(read("app.sock")).resolves.toBeNull();
      await expect(
        disk.probeFiles({
          worktree,
          paths: ["app.sock", "src/app.ts"],
          sniffBytes: 8,
        }),
      ).resolves.toEqual([null, new TextEncoder().encode("inside")]);
    } finally {
      await new Promise<void>((resolve) => {
        socket.close(() => {
          resolve();
        });
      });
    }
  });
});

describe.each([
  ["NodeWorktreeDiskAdapter", realDisk],
  ["InMemoryWorktreeDiskAdapter", memoryDisk],
])("%s, on what a removal must know", (_name, open) => {
  let disk: Disk;
  let repoFolder: string;

  beforeEach(async () => {
    disk = await open();
    repoFolder = join(
      disk.port.worktreesFolder(),
      `platform-${String(Date.now())}-${String(Math.random()).slice(2)}`,
    );
    await disk.makeFolder(repoFolder);
  });

  afterEach(async () => {
    await rm(repoFolder, { recursive: true, force: true });
    await disk.close();
  });

  it("says a folder, a file and a broken link are present, and an absent path missing", async () => {
    await disk.makeFolder(join(disk.root, "folder"));
    await disk.makeFile(join(disk.root, "file"));
    await disk.link(join(disk.root, "broken"), join(disk.root, "nowhere"));

    await expect(disk.port.presence(join(disk.root, "folder"))).resolves.toBe(
      "present",
    );
    await expect(disk.port.presence(join(disk.root, "file"))).resolves.toBe(
      "present",
    );
    await expect(disk.port.presence(join(disk.root, "broken"))).resolves.toBe(
      "present",
    );
    await expect(disk.port.presence(join(disk.root, "absent"))).resolves.toBe(
      "missing",
    );
  });

  it("reads the real path of a path through its links, keeping a missing end", async () => {
    const elsewhere = join(disk.root, "elsewhere");
    await disk.makeFolder(elsewhere);
    await disk.link(join(disk.root, "linked"), elsewhere);

    await expect(
      disk.port.realPath(join(disk.root, "linked", "gone")),
    ).resolves.toBe(join(await disk.real(elsewhere), "gone"));
  });

  it("reads the real paths, the nature and the device of a worktree folder", async () => {
    const worktree = join(repoFolder, "fix");
    await disk.makeFolder(worktree);
    await disk.makeFolder(join(disk.root, "repo"));

    await expect(
      disk.port.removalFacts({
        path: worktree,
        repoRoot: join(disk.root, "repo"),
      }),
    ).resolves.toEqual({
      real: await disk.real(worktree),
      worktreesFolder: await disk.real(disk.port.worktreesFolder()),
      repoRoot: await disk.real(join(disk.root, "repo")),
      folder: true,
      sameDevice: true,
    });
  });

  it("reads a missing worktree folder as a folder under its real parent", async () => {
    const facts = await disk.port.removalFacts({
      path: join(repoFolder, "gone"),
      repoRoot: disk.root,
    });

    expect(facts).toMatchObject({
      real: join(await disk.real(repoFolder), "gone"),
      folder: true,
      sameDevice: true,
    });
  });

  it("follows a link to where it leads, and says the link is not a folder", async () => {
    const elsewhere = join(disk.root, "elsewhere");
    await disk.makeFolder(elsewhere);
    const worktree = join(repoFolder, "linked");
    await disk.link(worktree, elsewhere);

    const facts = await disk.port.removalFacts({
      path: worktree,
      repoRoot: disk.root,
    });

    expect(facts).toMatchObject({
      real: await disk.real(elsewhere),
      folder: false,
    });
  });

  it("reads the repository root as itself, and a folder outside the worktrees as where it is", async () => {
    const repo = join(disk.root, "repo");
    await disk.makeFolder(repo);

    const onRoot = await disk.port.removalFacts({ path: repo, repoRoot: repo });

    expect(onRoot.real).toBe(onRoot.repoRoot);
    expect(onRoot.real).toBe(await disk.real(repo));
    expect(onRoot.real?.startsWith(`${onRoot.worktreesFolder ?? ""}/`)).toBe(
      false,
    );
  });

  it("says a file is not a folder", async () => {
    const worktree = join(repoFolder, "file");
    await disk.makeFile(worktree);

    await expect(
      disk.port.removalFacts({ path: worktree, repoRoot: disk.root }),
    ).resolves.toMatchObject({ folder: false });
  });
});

describe.skipIf(RUNS_AS_ROOT)(
  "NodeWorktreeDiskAdapter, when it cannot look",
  () => {
    let root: string;

    beforeEach(async () => {
      root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-disk-")));
    });

    afterEach(async () => {
      await chmod(join(root, "shut"), 0o700);
      await rm(root, { recursive: true, force: true });
    });

    it("says unknown, and reads no fact it cannot see", async () => {
      const disk = new NodeWorktreeDiskAdapter(KEPT_DOCUMENTS);
      const worktree = join(root, "shut", "fix");
      await mkdir(worktree, { recursive: true });
      await chmod(join(root, "shut"), 0o000);

      await expect(disk.presence(worktree)).resolves.toBe("unknown");
      await expect(
        disk.removalFacts({ path: worktree, repoRoot: root }),
      ).resolves.toMatchObject({ real: null, folder: null, sameDevice: null });
    });
  },
);
