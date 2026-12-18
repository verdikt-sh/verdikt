import type * as FsPromises from "node:fs/promises";
import {
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  readScriptFile,
  SCRIPT_MAX_BYTES,
  scriptPresenceAt,
  strictUtf8,
} from "@repo/core/libs/fs/script-file";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const opening = vi.hoisted(() => ({
  before: null as (() => Promise<void>) | null,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      await opening.before?.();
      return actual.open(...args);
    },
  };
});

describe("script file on a real disk", () => {
  let base: string;
  let root: string;

  async function write(path: string, content: string): Promise<void> {
    await mkdir(dirname(join(base, path)), { recursive: true });
    await writeFile(join(base, path), content);
  }

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "verdikt-script-")));
    root = join(base, "repo");
    await mkdir(root);
  });

  afterEach(async () => {
    opening.before = null;
    await rm(base, { recursive: true, force: true });
  });

  it("reads the bytes of a regular file under the root", async () => {
    await write("repo/scripts/check.sh", "echo ok");

    const read = await readScriptFile({ root, path: "scripts/check.sh" });

    expect(read.kind === "file" ? strictUtf8(read.bytes) : null).toBe(
      "echo ok",
    );
    await expect(
      scriptPresenceAt({ root, path: "scripts/check.sh" }),
    ).resolves.toBe("file");
  });

  it("refuses a script reached through a linked folder below the root", async () => {
    await write("elsewhere/check.sh", "echo away");
    await symlink(join(base, "elsewhere"), join(root, "scripts"));

    await expect(
      readScriptFile({ root, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "link" });
    await expect(
      scriptPresenceAt({ root, path: "scripts/check.sh" }),
    ).resolves.toBe("link");
  });

  it("refuses a script whose folder became a link between the walk and the open", async () => {
    await write("repo/scripts/check.sh", "echo ok");
    opening.before = async () => {
      await rename(join(root, "scripts"), join(base, "moved"));
      await symlink(join(base, "moved"), join(root, "scripts"));
    };

    await expect(
      readScriptFile({ root, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "link" });
  });

  it("refuses a link as the script itself", async () => {
    await write("elsewhere/check.sh", "echo away");
    await mkdir(join(root, "scripts"));
    await symlink(
      join(base, "elsewhere/check.sh"),
      join(root, "scripts/check.sh"),
    );

    await expect(
      readScriptFile({ root, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "link" });
    await expect(
      scriptPresenceAt({ root, path: "scripts/check.sh" }),
    ).resolves.toBe("link");
  });

  it("refuses a path that escapes the root", async () => {
    await write("elsewhere/check.sh", "echo away");

    await expect(
      readScriptFile({ root, path: "../elsewhere/check.sh" }),
    ).resolves.toEqual({ kind: "other" });
    await expect(
      readScriptFile({ root, path: join(base, "elsewhere/check.sh") }),
    ).resolves.toEqual({ kind: "other" });
    await expect(
      scriptPresenceAt({ root, path: "../elsewhere/check.sh" }),
    ).resolves.toBe("other");
  });

  it("tells a missing script, a folder and a script over its size", async () => {
    await mkdir(join(root, "scripts"));
    await write("repo/big.sh", "x".repeat(SCRIPT_MAX_BYTES + 1));

    await expect(
      readScriptFile({ root, path: "scripts/none.sh" }),
    ).resolves.toEqual({ kind: "missing" });
    await expect(
      readScriptFile({ root, path: "none/check.sh" }),
    ).resolves.toEqual({ kind: "missing" });
    await expect(readScriptFile({ root, path: "scripts" })).resolves.toEqual({
      kind: "other",
    });
    await expect(readScriptFile({ root, path: "big.sh" })).resolves.toEqual({
      kind: "too-big",
    });
    await expect(
      scriptPresenceAt({ root, path: "scripts/none.sh" }),
    ).resolves.toBe("missing");
    await expect(scriptPresenceAt({ root, path: "scripts" })).resolves.toBe(
      "other",
    );
  });
});

describe("strictUtf8", () => {
  it("decodes UTF-8 and refuses invalid bytes", () => {
    expect(strictUtf8(new TextEncoder().encode("échec"))).toBe("échec");
    expect(strictUtf8(new Uint8Array([0xff, 0xfe, 0x00]))).toBeNull();
  });
});
