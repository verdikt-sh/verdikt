import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isRunnableFile } from "@repo/core/libs/fs/is-runnable-file";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("isRunnableFile", () => {
  let base: string;

  async function write(name: string, mode: number): Promise<string> {
    const path = join(base, name);
    await writeFile(path, "#!/bin/sh\n");
    await chmod(path, mode);
    return path;
  }

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt-runnable-"));
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it("takes a file this user may run, and a link to one", async () => {
    const program = await write("git", 0o755);
    await symlink(program, join(base, "link"));

    await expect(isRunnableFile(program)).resolves.toBe(true);
    await expect(isRunnableFile(join(base, "link"))).resolves.toBe(true);
  });

  it("refuses a file nobody may run, a folder and a path with nothing there", async () => {
    await mkdir(join(base, "folder"));

    await expect(isRunnableFile(await write("notes", 0o644))).resolves.toBe(
      false,
    );
    await expect(isRunnableFile(join(base, "folder"))).resolves.toBe(false);
    await expect(isRunnableFile(join(base, "none"))).resolves.toBe(false);
  });
});
