import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { InMemoryWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-worktree-disk.adapter";
import { NodeWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/node-worktree-disk.adapter";
import type { WorktreeDiskPort } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: WorktreeDiskPort;
  root: string;
  kept: string;
  makeFolder: (path: string) => Promise<void>;
  write: (path: string, content: string) => Promise<void>;
  read: (path: string) => Promise<string | null>;
  remove: (path: string) => Promise<void>;
  lock: (path: string) => Promise<void>;
  link: (path: string, target: string) => Promise<void>;
  close: () => Promise<void>;
}

const RUNS_AS_ROOT = process.getuid?.() === 0;
const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = `${TASK}-2`;
const TASK_FOLDER = ".verdikt/tasks/fix-the-login";

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function realDisk(): Promise<Disk> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-kept-")));
  const kept = join(root, "app-data", "archived-documents");
  const locked: string[] = [];
  return {
    port: new NodeWorktreeDiskAdapter({ keptDocuments: kept }),
    root,
    kept,
    makeFolder: async (path) => {
      await mkdir(path, { recursive: true });
    },
    write: async (path, content) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    },
    read: (path) => readFile(path, "utf8").catch(() => null),
    remove: (path) => rm(path, { recursive: true, force: true }),
    lock: async (path) => {
      locked.push(path);
      await chmod(path, 0o000);
    },
    link: async (path, target) => {
      await mkdir(dirname(path), { recursive: true });
      await symlink(target, path);
    },
    close: async () => {
      for (const path of locked) {
        await chmod(path, 0o600);
      }
      await rm(root, { recursive: true, force: true });
    },
  };
}

function memoryDisk(): Promise<Disk> {
  const root = "/fake/disk";
  const kept = join(root, "app-data", "archived-documents");
  const port = new InMemoryWorktreeDiskAdapter(kept);
  return Promise.resolve({
    port,
    root,
    kept,
    makeFolder: (path) => {
      port.makeFolder(path);
      return Promise.resolve();
    },
    write: (path, content) => {
      port.writeFile({ path, content });
      return Promise.resolve();
    },
    read: (path) => Promise.resolve(port.files.get(path) ?? null),
    remove: (path) => {
      port.dropFolder(path);
      return Promise.resolve();
    },
    lock: (path) => {
      port.lock(path);
      return Promise.resolve();
    },
    link: (path, target) => {
      port.link(path, target);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeWorktreeDiskAdapter", realDisk],
  ["InMemoryWorktreeDiskAdapter", memoryDisk],
])("the kept documents of %s", (_name, open) => {
  let disk: Disk;
  let worktree: string;

  beforeEach(async () => {
    disk = await open();
    worktree = join(disk.root, "worktree");
    await disk.makeFolder(worktree);
  });

  afterEach(async () => {
    await disk.close();
  });

  function keep(paths: string[], taskId = TASK) {
    return disk.port.keepDocuments({ worktree, taskId, paths });
  }

  async function writeIn(path: string, content: string): Promise<void> {
    await disk.write(join(worktree, path), content);
  }

  async function emptied(): Promise<string> {
    const fresh = join(disk.root, "recreated");
    await disk.makeFolder(fresh);
    return fresh;
  }

  it("copies the files of a folder, deep, and a lone file, then lists them", async () => {
    await writeIn(`${TASK_FOLDER}/task.md`, "Fix the login");
    await writeIn(`${TASK_FOLDER}/research/notes.md`, "Notes");
    await writeIn("docs/rates.md", "Rates");

    await expect(keep([TASK_FOLDER, "docs/rates.md"])).resolves.toEqual({
      kept: [
        `${TASK_FOLDER}/research/notes.md`,
        `${TASK_FOLDER}/task.md`,
        "docs/rates.md",
      ],
      skipped: [],
    });
    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual([
      `${TASK_FOLDER}/research/notes.md`,
      `${TASK_FOLDER}/task.md`,
      "docs/rates.md",
    ]);
  });

  it("skips links, what is missing and every path that leaves the worktree", async () => {
    await writeIn(`${TASK_FOLDER}/task.md`, "Fix the login");
    await disk.write(join(disk.root, "outside", "secret.md"), "secret");
    await disk.link(
      join(worktree, TASK_FOLDER, "linked.md"),
      join(disk.root, "outside", "secret.md"),
    );
    await disk.link(join(worktree, "docs"), join(disk.root, "outside"));

    const kept = await keep([
      TASK_FOLDER,
      "docs",
      "docs/secret.md",
      "../outside/secret.md",
      join(disk.root, "outside", "secret.md"),
      "missing.md",
    ]);

    expect(kept.kept).toEqual([`${TASK_FOLDER}/task.md`]);
    expect(
      kept.skipped.toSorted((one, other) => one.path.localeCompare(other.path)),
    ).toEqual(
      [
        { path: `${TASK_FOLDER}/linked.md`, reason: "outside" },
        { path: "docs", reason: "outside" },
        { path: "docs/secret.md", reason: "outside" },
        { path: "../outside/secret.md", reason: "outside" },
        { path: join(disk.root, "outside", "secret.md"), reason: "outside" },
        { path: "missing.md", reason: "missing" },
      ].toSorted((one, other) => one.path.localeCompare(other.path)),
    );
  });

  it("skips a folder that holds no file, at the top or deep", async () => {
    await disk.makeFolder(join(worktree, "empty"));
    await writeIn("docs/rates.md", "Rates");
    await disk.makeFolder(join(worktree, "docs", "drafts"));

    await expect(keep(["empty", "docs"])).resolves.toEqual({
      kept: ["docs/rates.md"],
      skipped: [
        { path: "empty", reason: "missing" },
        { path: "docs/drafts", reason: "missing" },
      ],
    });
  });

  it.skipIf(RUNS_AS_ROOT)(
    "skips a file it cannot read, and still copies the others",
    async () => {
      await writeIn("readable.md", "Readable");
      await writeIn("shut.md", "Shut");
      await disk.lock(join(worktree, "shut.md"));

      await expect(keep(["readable.md", "shut.md"])).resolves.toEqual({
        kept: ["readable.md"],
        skipped: [{ path: "shut.md", reason: "unreadable" }],
      });
    },
  );

  it("replaces the previous copy with the next one", async () => {
    await writeIn("first.md", "First");
    await writeIn("second.md", "Second");
    await keep(["first.md"]);

    await keep(["second.md"]);

    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual(["second.md"]);
    const fresh = await emptied();
    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({
      putBack: ["second.md"],
      alreadyThere: [],
      failed: [],
    });
    await expect(disk.read(join(fresh, "first.md"))).resolves.toBeNull();
  });

  it("keeps the previous copy when nothing could be copied", async () => {
    await writeIn("first.md", "First");
    await keep(["first.md"]);

    await expect(keep(["missing.md"])).resolves.toEqual({
      kept: [],
      skipped: [{ path: "missing.md", reason: "missing" }],
    });
    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual(["first.md"]);
  });

  it("ignores a copy left half made, and clears it at the next copy", async () => {
    const half = join(disk.kept, `${TASK}.left.tmp`);
    await disk.write(
      join(half, "manifest.json"),
      JSON.stringify({ version: 1, paths: ["half.md"] }),
    );
    await disk.write(join(half, "files", "half.md"), "Half");

    await expect(disk.port.keptDocuments(TASK)).resolves.toBeNull();
    await writeIn("first.md", "First");
    await keep(["first.md"]);
    await expect(disk.read(join(half, "manifest.json"))).resolves.toBeNull();
  });

  it("reads a copy left aside between the two renames as the copy", async () => {
    const aside = join(disk.kept, `${TASK}.left.old`);
    await disk.write(
      join(aside, "manifest.json"),
      JSON.stringify({ version: 1, paths: ["first.md"] }),
    );
    await disk.write(join(aside, "files", "first.md"), "First");

    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual(["first.md"]);
    const fresh = await emptied();
    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({ putBack: ["first.md"], alreadyThere: [], failed: [] });
    await expect(disk.read(join(fresh, "first.md"))).resolves.toBe("First");
  });

  it.each([
    ["no manifest", null],
    ["a manifest that is not JSON", "{"],
    ["a manifest of another shape", JSON.stringify({ paths: ["a.md"] })],
    [
      "a manifest with a path out of the worktree",
      JSON.stringify({ version: 1, paths: ["../a.md"] }),
    ],
  ])("has no copy with %s", async (_case, manifest) => {
    if (manifest !== null) {
      await disk.write(join(disk.kept, TASK, "manifest.json"), manifest);
    }

    await expect(disk.port.keptDocuments(TASK)).resolves.toBeNull();
    await expect(
      disk.port.putBackDocuments({ worktree, taskId: TASK }),
    ).resolves.toBeNull();
  });

  it("has no copy when a file its manifest lists is missing", async () => {
    await writeIn("first.md", "First");
    await writeIn("second.md", "Second");
    await keep(["first.md", "second.md"]);
    await disk.remove(join(disk.kept, TASK, "files", "second.md"));
    const fresh = await emptied();

    await expect(disk.port.keptDocuments(TASK)).resolves.toBeNull();
    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toBeNull();
    await expect(disk.read(join(fresh, "first.md"))).resolves.toBeNull();
  });

  it("leaves a task folder ignore file already there as it is", async () => {
    await writeIn(`${TASK_FOLDER}/task.md`, "Fix the login");
    await keep([TASK_FOLDER]);
    const fresh = await emptied();
    await disk.write(join(fresh, ".verdikt/tasks/.gitignore"), "notes/\n");

    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({
      putBack: [`${TASK_FOLDER}/task.md`],
      alreadyThere: [],
      failed: [],
    });
    await expect(
      disk.read(join(fresh, ".verdikt/tasks/.gitignore")),
    ).resolves.toBe("notes/\n");
  });

  it("puts the documents back in an empty worktree, under an ignored task folder", async () => {
    await writeIn(`${TASK_FOLDER}/task.md`, "Fix the login");
    await writeIn("docs/rates.md", "Rates");
    await keep([TASK_FOLDER, "docs/rates.md"]);
    const fresh = await emptied();

    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({
      putBack: [`${TASK_FOLDER}/task.md`, "docs/rates.md"],
      alreadyThere: [],
      failed: [],
    });
    await expect(disk.read(join(fresh, TASK_FOLDER, "task.md"))).resolves.toBe(
      "Fix the login",
    );
    await expect(disk.read(join(fresh, "docs/rates.md"))).resolves.toBe(
      "Rates",
    );
    await expect(
      disk.read(join(fresh, ".verdikt/tasks/.gitignore")),
    ).resolves.toBe("*\n");
    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual([
      `${TASK_FOLDER}/task.md`,
      "docs/rates.md",
    ]);
  });

  it("never overwrites a file already there", async () => {
    await writeIn("docs/rates.md", "Kept rates");
    await writeIn("docs/notes.md", "Kept notes");
    await keep(["docs"]);
    const fresh = await emptied();
    await disk.write(join(fresh, "docs/rates.md"), "Checked out rates");

    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({
      putBack: ["docs/notes.md"],
      alreadyThere: ["docs/rates.md"],
      failed: [],
    });
    await expect(disk.read(join(fresh, "docs/rates.md"))).resolves.toBe(
      "Checked out rates",
    );
  });

  it("counts a link to nothing where a kept file goes as not put back", async () => {
    await writeIn("docs/rates.md", "Rates");
    await keep(["docs"]);
    const fresh = await emptied();
    await disk.link(
      join(fresh, "docs", "rates.md"),
      join(disk.root, "nowhere.md"),
    );

    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({
      putBack: [],
      alreadyThere: [],
      failed: [{ path: "docs/rates.md", reason: "unwritable" }],
    });
    await expect(disk.read(join(disk.root, "nowhere.md"))).resolves.toBeNull();
  });

  it("leaves a file staged by a stopped put back out of the copy, and clears it at the next one", async () => {
    const staged = `${TASK_FOLDER}/.verdikt-0190a3c2-7b1e-4c00-8000-000000000001.tmp`;
    const mine = [
      `${TASK_FOLDER}/.0190a3c2-7b1e-4c00-8000-000000000001.tmp`,
      `${TASK_FOLDER}/.verdikt-notes.tmp`,
      `${TASK_FOLDER}/task.md`,
    ];
    await writeIn(staged, "Half");
    for (const path of mine) {
      await writeIn(path, "Mine");
    }

    await expect(keep([TASK_FOLDER])).resolves.toEqual({
      kept: mine,
      skipped: [],
    });
    await disk.port.putBackDocuments({ worktree, taskId: TASK });

    await expect(disk.read(join(worktree, staged))).resolves.toBeNull();
    for (const path of mine) {
      await expect(disk.read(join(worktree, path))).resolves.toBe("Mine");
    }
  });

  it("puts nothing back through a folder that links out of the worktree", async () => {
    await writeIn("deep/er/notes.md", "Notes");
    await keep(["deep"]);
    const fresh = await emptied();
    const outside = join(disk.root, "outside");
    await disk.makeFolder(outside);
    await disk.link(join(fresh, "deep"), outside);

    await expect(
      disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
    ).resolves.toEqual({
      putBack: [],
      alreadyThere: [],
      failed: [{ path: "deep/er/notes.md", reason: "unwritable" }],
    });
    await expect(disk.port.presence(join(outside, "er"))).resolves.toBe(
      "missing",
    );
  });

  it.skipIf(RUNS_AS_ROOT)(
    "names the kept files it could not write, puts back the others, and leaves the copy whole",
    async () => {
      await writeIn("docs/notes.md", "Notes");
      await writeIn("docs/shut/plan.md", "Plan");
      await keep(["docs"]);
      const fresh = await emptied();
      await disk.makeFolder(join(fresh, "docs", "shut"));
      await disk.lock(join(fresh, "docs", "shut"));

      await expect(
        disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
      ).resolves.toEqual({
        putBack: ["docs/notes.md"],
        alreadyThere: [],
        failed: [{ path: "docs/shut/plan.md", reason: "unwritable" }],
      });
      await expect(disk.port.keptDocuments(TASK)).resolves.toEqual([
        "docs/notes.md",
        "docs/shut/plan.md",
      ]);
    },
  );

  it.skipIf(RUNS_AS_ROOT)(
    "names the kept files it could not read, unless one is there already",
    async () => {
      await writeIn("notes.md", "Notes");
      await writeIn("plan.md", "Plan");
      await writeIn("rates.md", "Rates");
      await keep(["notes.md", "plan.md", "rates.md"]);
      const fresh = await emptied();
      await disk.write(join(fresh, "rates.md"), "New rates");
      await disk.lock(join(disk.kept, TASK, "files", "plan.md"));
      await disk.lock(join(disk.kept, TASK, "files", "rates.md"));

      await expect(
        disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
      ).resolves.toEqual({
        putBack: ["notes.md"],
        alreadyThere: ["rates.md"],
        failed: [{ path: "plan.md", reason: "unreadable" }],
      });
    },
  );

  it.skipIf(RUNS_AS_ROOT)(
    "names the manifest when the copy itself cannot be read",
    async () => {
      await writeIn("notes.md", "Notes");
      await keep(["notes.md"]);
      const fresh = await emptied();
      await disk.lock(join(disk.kept, TASK, "manifest.json"));

      await expect(
        disk.port.putBackDocuments({ worktree: fresh, taskId: TASK }),
      ).resolves.toEqual({
        putBack: [],
        alreadyThere: [],
        failed: [{ path: "manifest.json", reason: "unreadable" }],
      });
    },
  );

  it("sets a copy aside whole, where no later copy clears it", async () => {
    await writeIn("notes.md", "Notes");
    await keep(["notes.md"]);

    const aside = await disk.port.setKeptAside(TASK);

    await expect(disk.port.keptDocuments(TASK)).resolves.toBeNull();
    await writeIn("plan.md", "Plan");
    await keep(["plan.md"]);
    await keep(["plan.md"]);
    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual(["plan.md"]);
    expect(dirname(aside ?? "")).toBe(disk.kept);
    await expect(
      disk.read(join(aside ?? "", "files", "notes.md")),
    ).resolves.toBe("Notes");
    await expect(disk.port.setKeptAside("never-kept")).resolves.toBeNull();
  });

  it("puts given files back in an empty worktree, under an ignored task folder", async () => {
    const fresh = await emptied();

    await expect(
      disk.port.putBackFiles({
        worktree: fresh,
        files: [
          { path: `${TASK_FOLDER}/notes.md`, content: bytesOf("Notes") },
          { path: "docs/rates.html", content: bytesOf("<p>Rates</p>") },
        ],
      }),
    ).resolves.toEqual({
      putBack: [`${TASK_FOLDER}/notes.md`, "docs/rates.html"],
      alreadyThere: [],
    });
    await expect(disk.read(join(fresh, TASK_FOLDER, "notes.md"))).resolves.toBe(
      "Notes",
    );
    await expect(disk.read(join(fresh, "docs/rates.html"))).resolves.toBe(
      "<p>Rates</p>",
    );
    await expect(
      disk.read(join(fresh, ".verdikt/tasks/.gitignore")),
    ).resolves.toBe("*\n");
  });

  it("never overwrites a given file already there", async () => {
    const fresh = await emptied();
    await disk.write(join(fresh, "docs/rates.md"), "Checked out rates");

    await expect(
      disk.port.putBackFiles({
        worktree: fresh,
        files: [
          { path: "docs/rates.md", content: bytesOf("Server rates") },
          { path: "docs/notes.md", content: bytesOf("Notes") },
        ],
      }),
    ).resolves.toEqual({
      putBack: ["docs/notes.md"],
      alreadyThere: ["docs/rates.md"],
    });
    await expect(disk.read(join(fresh, "docs/rates.md"))).resolves.toBe(
      "Checked out rates",
    );
    await expect(
      disk.read(join(fresh, ".verdikt/tasks/.gitignore")),
    ).resolves.toBeNull();
  });

  it("puts no given file through a folder that links out, nor out of the worktree", async () => {
    const fresh = await emptied();
    const outside = join(disk.root, "outside");
    await disk.makeFolder(outside);
    await disk.link(join(fresh, "deep"), outside);

    await expect(
      disk.port.putBackFiles({
        worktree: fresh,
        files: [
          { path: "deep/notes.md", content: bytesOf("Notes") },
          { path: "../escape.md", content: bytesOf("Escape") },
          { path: join(disk.root, "absolute.md"), content: bytesOf("Abs") },
          { path: "kept.md", content: bytesOf("Kept") },
        ],
      }),
    ).resolves.toEqual({ putBack: ["kept.md"], alreadyThere: [] });
    await expect(disk.read(join(outside, "notes.md"))).resolves.toBeNull();
    await expect(disk.read(join(disk.root, "escape.md"))).resolves.toBeNull();
    await expect(disk.read(join(disk.root, "absolute.md"))).resolves.toBeNull();
  });

  it.skipIf(RUNS_AS_ROOT)(
    "skips a given file it cannot write, and still puts back the others",
    async () => {
      const fresh = await emptied();
      await disk.makeFolder(join(fresh, "docs", "shut"));
      await disk.lock(join(fresh, "docs", "shut"));

      await expect(
        disk.port.putBackFiles({
          worktree: fresh,
          files: [
            { path: "docs/shut/plan.md", content: bytesOf("Plan") },
            { path: "docs/notes.md", content: bytesOf("Notes") },
            { path: `${TASK_FOLDER}/review.md`, content: bytesOf("Review") },
          ],
        }),
      ).resolves.toEqual({
        putBack: ["docs/notes.md", `${TASK_FOLDER}/review.md`],
        alreadyThere: [],
      });
      await expect(disk.read(join(fresh, "docs/notes.md"))).resolves.toBe(
        "Notes",
      );
      await expect(
        disk.read(join(fresh, TASK_FOLDER, "review.md")),
      ).resolves.toBe("Review");
    },
  );

  it("puts a path given twice back once, with its first content", async () => {
    const fresh = await emptied();

    await expect(
      disk.port.putBackFiles({
        worktree: fresh,
        files: [
          { path: "docs/notes.md", content: bytesOf("First") },
          { path: "docs/notes.md", content: bytesOf("Second") },
        ],
      }),
    ).resolves.toEqual({ putBack: ["docs/notes.md"], alreadyThere: [] });
    await expect(disk.read(join(fresh, "docs/notes.md"))).resolves.toBe(
      "First",
    );
  });

  it("keeps the copies of two tasks apart", async () => {
    await writeIn("first.md", "First");
    await writeIn("second.md", "Second");
    await keep(["second.md"], OTHER_TASK);

    await keep(["first.md"]);
    await keep(["first.md"]);

    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual(["first.md"]);
    await expect(disk.port.keptDocuments(OTHER_TASK)).resolves.toEqual([
      "second.md",
    ]);
    await expect(disk.port.keptDocuments("never-kept")).resolves.toBeNull();
  });

  it("reads a kept file it lists, within the size given", async () => {
    await writeIn(`${TASK_FOLDER}/task.md`, "Fix the login");
    await writeIn("docs/rates.md", "Rates");
    await keep([TASK_FOLDER, "docs/rates.md"]);
    const read = (path: string, maxBytes = 100) =>
      disk.port.readKeptDocument({ taskId: TASK, path, maxBytes });

    await expect(read(`${TASK_FOLDER}/task.md`)).resolves.toEqual(
      bytesOf("Fix the login"),
    );
    await expect(read("docs/rates.md")).resolves.toEqual(bytesOf("Rates"));
    await expect(read("docs/rates.md", 4)).resolves.toBeNull();
    await expect(read("docs/other.md")).resolves.toBeNull();
    await expect(read("../docs/rates.md")).resolves.toBeNull();
    await expect(
      disk.port.readKeptDocument({
        taskId: OTHER_TASK,
        path: "docs/rates.md",
        maxBytes: 100,
      }),
    ).resolves.toBeNull();
  });

  it("reads a copy left aside where it lies, without moving it", async () => {
    const aside = join(disk.kept, `${TASK}.left.old`);
    await disk.write(
      join(aside, "manifest.json"),
      JSON.stringify({ version: 1, paths: ["first.md"] }),
    );
    await disk.write(join(aside, "files", "first.md"), "First");

    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual(["first.md"]);
    await expect(
      disk.port.readKeptDocument({
        taskId: TASK,
        path: "first.md",
        maxBytes: 100,
      }),
    ).resolves.toEqual(bytesOf("First"));
    await expect(disk.read(join(aside, "files", "first.md"))).resolves.toBe(
      "First",
    );
    await expect(
      disk.read(join(disk.kept, TASK, "manifest.json")),
    ).resolves.toBeNull();
  });

  it.each(["..", "../escape", "a/b", ""])(
    "refuses the task id %j",
    async (taskId) => {
      await writeIn("first.md", "First");

      await expect(keep(["first.md"], taskId)).rejects.toThrow("not a task id");
      await expect(disk.port.keptDocuments(taskId)).rejects.toThrow(
        "not a task id",
      );
      await expect(
        disk.port.putBackDocuments({ worktree, taskId }),
      ).rejects.toThrow("not a task id");
    },
  );
});
