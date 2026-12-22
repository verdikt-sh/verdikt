import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import {
  IN_MEMORY_SCRIPT_HOME,
  InMemoryScriptDiskAdapter,
} from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import { NodeScriptDiskAdapter } from "@repo/core/modules/script/adapters/script-disk/node-script-disk.adapter";
import type { ScriptDiskPort } from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const LAUNCH = ".verdikt/launch.sh";

interface Disk {
  port: ScriptDiskPort;
  worktree: string;
  home: string;
  write: (path: string, content: string | Uint8Array) => Promise<void>;
  link: (path: string) => Promise<void>;
  modeOf: (path: string) => Promise<number | null>;
  close: () => Promise<void>;
}

async function write(
  path: string,
  content: string | Uint8Array,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function realDisk(): Promise<Disk> {
  const worktree = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-script-disk-")),
  );
  return {
    port: new NodeScriptDiskAdapter(),
    worktree,
    home: homedir(),
    write,
    link: async (path) => {
      const target = join(worktree, "elsewhere.sh");
      await write(target, "echo elsewhere\n");
      await symlink(target, path);
    },
    modeOf: async (path) => {
      try {
        return (await stat(path)).mode & 0o777;
      } catch {
        return null;
      }
    },
    close: () => rm(worktree, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryScriptDiskAdapter();
  return Promise.resolve({
    port,
    worktree: "/fake/worktree",
    home: IN_MEMORY_SCRIPT_HOME,
    write: (path, content) => {
      port.write(path, content);
      return Promise.resolve();
    },
    link: (path) => {
      port.link(path);
      return Promise.resolve();
    },
    modeOf: (path) => Promise.resolve(port.modeOf(path)),
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeScriptDiskAdapter", realDisk],
  ["InMemoryScriptDiskAdapter", memoryDisk],
])("%s keeps the script disk port's contract", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("reads a script's exact text, its byte order mark and line endings included", async () => {
    const content = "﻿#!/bin/sh\r\necho é\n";
    await disk.write(join(disk.worktree, LAUNCH), content);

    await expect(
      disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
    ).resolves.toEqual({ kind: "found", content });
  });

  it("says a script is absent when the worktree has none", async () => {
    await expect(
      disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
    ).resolves.toEqual({ kind: "absent" });
  });

  it("refuses a symbolic link, so what runs is the file the worktree holds", async () => {
    await disk.write(join(disk.worktree, ".verdikt/keep"), "");
    await disk.link(join(disk.worktree, LAUNCH));

    await expect(
      disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
    ).resolves.toEqual({ kind: "unreadable", reason: "not-a-file" });
  });

  it("refuses a script over 256 KiB", async () => {
    await disk.write(join(disk.worktree, LAUNCH), "#".repeat(256 * 1024 + 1));

    await expect(
      disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
    ).resolves.toEqual({ kind: "unreadable", reason: "too-big" });
  });

  it("refuses a script that is not UTF-8", async () => {
    await disk.write(
      join(disk.worktree, LAUNCH),
      new Uint8Array([0x65, 0x63, 0xff, 0x0a]),
    );

    await expect(
      disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
    ).resolves.toEqual({ kind: "unreadable", reason: "not-utf8" });
  });

  it("writes a script that reads back as written, and never outside the worktree", async () => {
    const content = "#!/bin/sh\necho local\n";

    await expect(
      disk.port.writeScript({ worktree: disk.worktree, path: LAUNCH, content }),
    ).resolves.toBe(true);
    await expect(
      disk.port.writeScript({
        worktree: disk.worktree,
        path: "../escaped.sh",
        content,
      }),
    ).resolves.toBe(false);

    await expect(
      disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
    ).resolves.toEqual({ kind: "found", content });
  });

  it("gives a new scratch folder each time, and forgets what it held once discarded", async () => {
    const first = await disk.port.scratch();
    const second = await disk.port.scratch();
    expect(first).not.toBe(second);
    await disk.port.writeScript({ worktree: first, path: LAUNCH, content: "" });

    await disk.port.discard(first);
    await disk.port.discard(second);

    await expect(
      disk.port.read({ worktree: first, path: LAUNCH }),
    ).resolves.toEqual({ kind: "absent" });
  });

  it("copies a script's exact text in a folder of its own that only its owner reads, until discarded", async () => {
    const content = "#!/bin/sh\r\necho é\n";

    const first = await disk.port.copyOf({ name: "scripts/check.sh", content });
    const second = await disk.port.copyOf({
      name: "scripts/check.sh",
      content,
    });

    expect(first.folder).not.toBe(second.folder);
    expect(first.path).toBe(join(first.folder, "check.sh"));
    await expect(
      disk.port.read({ worktree: first.folder, path: basename(first.path) }),
    ).resolves.toEqual({ kind: "found", content });
    await expect(disk.modeOf(first.path)).resolves.toBe(0o600);

    await disk.port.discard(first.folder);
    await disk.port.discard(second.folder);

    await expect(
      disk.port.read({ worktree: first.folder, path: basename(first.path) }),
    ).resolves.toEqual({ kind: "absent" });
    await expect(disk.modeOf(second.path)).resolves.toBeNull();
  });

  it("shows a path under the home folder from ~, and any other path as it is", () => {
    expect(
      disk.port.shown(join(disk.home, "Verdikt", "worktrees", "platform", "x")),
    ).toBe("~/Verdikt/worktrees/platform/x");
    expect(disk.port.shown("/opt/elsewhere")).toBe("/opt/elsewhere");
  });
});

describe("NodeScriptDiskAdapter on a real disk", () => {
  it("refuses a script reached through a linked folder of the worktree", async () => {
    const disk = await realDisk();
    try {
      await disk.write(join(disk.worktree, "elsewhere", "launch.sh"), "echo\n");
      await symlink(
        join(disk.worktree, "elsewhere"),
        join(disk.worktree, ".verdikt"),
      );

      await expect(
        disk.port.read({ worktree: disk.worktree, path: LAUNCH }),
      ).resolves.toEqual({ kind: "unreadable", reason: "not-a-file" });
    } finally {
      await disk.close();
    }
  });
});
