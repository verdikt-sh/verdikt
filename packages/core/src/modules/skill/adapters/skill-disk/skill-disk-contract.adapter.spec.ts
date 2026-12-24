import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  IN_MEMORY_HOME,
  InMemorySkillDiskAdapter,
} from "@repo/core/modules/skill/adapters/skill-disk/in-memory-skill-disk.adapter";
import { NodeSkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/node-skill-disk.adapter";
import {
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { SKILL_FOLDER_MAX_BYTES } from "@repo/core/modules/skill/domain/services/skill-version/skill-version.domain-service";
import type { SkillFolderRead } from "@repo/core/modules/skill/domain/skill/skill-version.types";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

function textsOf(read: SkillFolderRead): Record<string, string> | null {
  return read.kind === "files"
    ? Object.fromEntries(
        read.files.map(({ path, bytes }) => [
          path,
          new TextDecoder().decode(bytes),
        ]),
      )
    : null;
}

interface Disk {
  port: SkillDiskPort;
  root: string;
  home: string;
  write: (skillsFolder: string, files: readonly SkillFile[]) => Promise<void>;
  close: () => Promise<void>;
}

async function realDisk(): Promise<Disk> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-skills-")));
  return {
    port: new NodeSkillDiskAdapter(new FakeLoggerAdapter()),
    root,
    home: process.env.HOME ?? "",
    write: async (skillsFolder, files) => {
      await mkdir(skillsFolder, { recursive: true });
      for (const { folder, text } of files) {
        await mkdir(join(skillsFolder, folder), { recursive: true });
        await writeFile(join(skillsFolder, folder, "SKILL.md"), text);
      }
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemorySkillDiskAdapter();
  return Promise.resolve({
    port,
    root: "/fake/disk",
    home: IN_MEMORY_HOME,
    write: (skillsFolder, files) => {
      port.put(skillsFolder, files);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeSkillDiskAdapter", realDisk],
  ["InMemorySkillDiskAdapter", memoryDisk],
])("%s", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("knows the home folder of the user", () => {
    expect(disk.port.home()).toBe(disk.home);
  });

  it("says where a skill sits, whether a file may be there, and leaves out what it is told to", async () => {
    const root = disk.root;
    await disk.write(join(root, "skills"), [
      { folder: "tdd", text: "Red, then green.\n" },
    ]);
    const file = "skills/tdd/SKILL.md";

    await expect(
      disk.port.sourceOf({ root, path: "skills/tdd" }),
    ).resolves.toBe("skills/tdd");
    await expect(
      disk.port.sourceOf({ root, path: "skills/none" }),
    ).resolves.toBeNull();
    await expect(disk.port.mayHoldFile({ root, path: file })).resolves.toBe(
      true,
    );
    await expect(
      disk.port.mayHoldFile({ root, path: "skills/tdd/none.md" }),
    ).resolves.toBe(false);
    await expect(
      disk.port.folder({
        path: join(root, "skills/tdd"),
        linksWithin: root,
        leavesOut: (source) => source === file,
      }),
    ).resolves.toEqual({ kind: "files", files: [] });
  });

  it("finds no skill in a folder that does not exist", async () => {
    await expect(disk.port.files(join(disk.root, "nowhere"))).resolves.toEqual(
      [],
    );
  });

  it("reads the SKILL.md of every sub-folder, by folder name, in no promised order", async () => {
    const skills = join(disk.root, "skills");
    await disk.write(skills, [
      { folder: "tdd", text: "---\nname: tdd\n---\nRed, then green.\n" },
      { folder: "create-plan", text: "Plan.\n" },
    ]);

    const read = await disk.port.files(skills);

    expect(read).toHaveLength(2);
    expect(read).toEqual(
      expect.arrayContaining([
        { folder: "create-plan", text: "Plan.\n" },
        { folder: "tdd", text: "---\nname: tdd\n---\nRed, then green.\n" },
      ]),
    );
  });

  it(`reads only the first ${SKILL_FILE_MAX_BYTES} bytes of a large SKILL.md`, async () => {
    const skills = join(disk.root, "skills");
    await disk.write(skills, [
      { folder: "big", text: "a".repeat(SKILL_FILE_MAX_BYTES + 100) },
    ]);

    await expect(disk.port.files(skills)).resolves.toEqual([
      { folder: "big", text: "a".repeat(SKILL_FILE_MAX_BYTES) },
    ]);
  });

  it("reads a whole skill folder, however long its SKILL.md is", async () => {
    const skills = join(disk.root, "skills");
    const text = "a".repeat(SKILL_FILE_MAX_BYTES + 100);
    await disk.write(skills, [{ folder: "big", text }]);

    const read = await disk.port.folder({
      path: join(skills, "big"),
      linksWithin: skills,
    });

    expect(textsOf(read)).toEqual({ "SKILL.md": text });
    await expect(
      disk.port.folder({ path: join(skills, "gone"), linksWithin: null }),
    ).resolves.toEqual({ kind: "unreadable" });
  });
});

describe("NodeSkillDiskAdapter on a real disk", () => {
  let root: string;
  let logger: FakeLoggerAdapter;
  let port: NodeSkillDiskAdapter;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-skills-")));
    logger = new FakeLoggerAdapter();
    port = new NodeSkillDiskAdapter(logger);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("skips a folder without SKILL.md and a file in place of a folder, without a warning", async () => {
    const skills = join(root, "skills");
    await mkdir(join(skills, "empty"), { recursive: true });
    await mkdir(join(skills, "tdd"));
    await writeFile(join(skills, "tdd", "SKILL.md"), "TDD.\n");
    await writeFile(join(skills, "notes.md"), "Not a skill.\n");

    await expect(port.files(skills)).resolves.toEqual([
      { folder: "tdd", text: "TDD.\n" },
    ]);
    expect(logger.entries).toEqual([]);
  });

  it("follows a symbolic link to a skill folder", async () => {
    const skills = join(root, "skills");
    const elsewhere = join(root, "shared", "deploy");
    await mkdir(elsewhere, { recursive: true });
    await writeFile(join(elsewhere, "SKILL.md"), "Deploy.\n");
    await mkdir(skills);
    await symlink(elsewhere, join(skills, "deploy"));

    await expect(port.files(skills)).resolves.toEqual([
      { folder: "deploy", text: "Deploy.\n" },
    ]);
  });

  it("finds no skill in a folder it cannot list, and says so", async () => {
    const skills = join(root, "skills");
    await mkdir(join(skills, "tdd"), { recursive: true });
    await chmod(skills, 0o000);
    const read = await port.files(skills);
    await chmod(skills, 0o755);

    expect(read).toEqual([]);
    expect(logger.entries).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "skills folder unreadable",
      }),
    ]);
  });

  it("reads every file of a skill folder, its links and what may run, without git's own files", async () => {
    const skill = join(root, "repo", "skills", "tdd");
    const shared = join(root, "repo", "shared");
    await mkdir(join(skill, ".git"), { recursive: true });
    await mkdir(join(skill, "lib"));
    await mkdir(shared);
    await writeFile(join(skill, "SKILL.md"), "TDD.\n");
    await writeFile(join(skill, ".git", "HEAD"), "ref");
    await writeFile(join(skill, "lib", "run.sh"), "echo", { mode: 0o755 });
    await writeFile(join(shared, "notes.md"), "Shared.\n");
    await writeFile(join(root, "secret"), "mine");
    await symlink(shared, join(skill, "shared"));
    await symlink(skill, join(skill, "lib", "loop"));
    await symlink(join(root, "nowhere"), join(skill, "dangling"));
    await symlink(join(root, "secret"), join(skill, "secret"));

    const within = await port.folder({
      path: skill,
      linksWithin: join(root, "repo"),
    });
    const anywhere = await port.folder({ path: skill, linksWithin: null });

    expect(textsOf(within)).toEqual({
      "SKILL.md": "TDD.\n",
      "lib/run.sh": "echo",
      "shared/notes.md": "Shared.\n",
    });
    expect(
      within.kind === "files" && within.files.map(({ source }) => source),
    ).toEqual([
      "skills/tdd/SKILL.md",
      "skills/tdd/lib/run.sh",
      "shared/notes.md",
    ]);
    expect(textsOf(anywhere)).toMatchObject({ secret: "mine" });
    expect(
      within.kind === "files" &&
        within.files
          .filter(({ executable }) => executable)
          .map(({ path }) => path),
    ).toEqual(["lib/run.sh"]);
  });

  it("refuses a skill folder that is too big to keep", async () => {
    const skill = join(root, "skills", "big");
    await mkdir(skill, { recursive: true });
    await writeFile(join(skill, "SKILL.md"), "Big.\n");
    await truncate(join(skill, "SKILL.md"), SKILL_FOLDER_MAX_BYTES + 1);

    await expect(
      port.folder({ path: skill, linksWithin: null }),
    ).resolves.toEqual({ kind: "too-big" });
  });

  it("skips a SKILL.md it cannot read, and says so", async () => {
    const skills = join(root, "skills");
    await mkdir(join(skills, "odd", "SKILL.md"), { recursive: true });
    await mkdir(join(skills, "tdd"));
    await writeFile(join(skills, "tdd", "SKILL.md"), "TDD.\n");

    await expect(port.files(skills)).resolves.toEqual([
      { folder: "tdd", text: "TDD.\n" },
    ]);
    expect(logger.entries).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "skill file unreadable",
      }),
    ]);
  });
});
