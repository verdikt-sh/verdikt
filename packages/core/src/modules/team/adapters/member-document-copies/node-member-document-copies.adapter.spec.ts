import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { NodeMemberDocumentCopiesAdapter } from "@repo/core/modules/team/adapters/member-document-copies/node-member-document-copies.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", { spy: true });

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

const TASK = "0193f5a0-7c1e-7a00-8000-000000000011";

const OTHER_TASK = "0193f5a0-7c1e-7a00-8000-000000000012";

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function modeOf(stats: { mode: number }): number {
  return stats.mode & 0o777;
}

describe("NodeMemberDocumentCopiesAdapter", () => {
  let data: string;
  let root: string;
  let legacyFolder: string;
  let logger: FakeLoggerAdapter;
  let copies: NodeMemberDocumentCopiesAdapter;

  beforeEach(async () => {
    data = await mkdtemp(join(tmpdir(), "verdikt-member-copies-"));
    root = join(data, "shared-documents");
    legacyFolder = join(data, "member-documents");
    logger = new FakeLoggerAdapter();
    copies = new NodeMemberDocumentCopiesAdapter({
      root,
      legacyFolder,
      logger,
    });
  });

  afterEach(async () => {
    await rm(data, { recursive: true, force: true });
  });

  async function legacyFolderGone(): Promise<boolean> {
    try {
      await stat(legacyFolder);
      return false;
    } catch {
      return true;
    }
  }

  it("writes a copy read-only, in folders anyone may read", async () => {
    await copies.write(
      { orgId: ORG, taskId: TASK, file: "repo/docs/notes.md" },
      bytesOf("notes"),
    );

    expect(
      modeOf(await stat(join(root, ORG, TASK, "repo", "docs", "notes.md"))),
    ).toBe(0o444);
    for (const folder of [
      join(root, ORG),
      join(root, ORG, TASK),
      join(root, ORG, TASK, "repo", "docs"),
    ]) {
      expect(modeOf(await stat(folder))).toBe(0o755);
    }
  });

  it("writes a new content over a read-only copy", async () => {
    const place = { orgId: ORG, taskId: TASK, file: "plan.md" };
    await copies.write(place, bytesOf("# v1"));

    await copies.write(place, bytesOf("# v2"));

    await expect(copies.read(place)).resolves.toEqual(bytesOf("# v2"));
    expect(modeOf(await stat(join(root, ORG, TASK, "plan.md")))).toBe(0o444);
  });

  it("leaves no half-written file behind when a write fails", async () => {
    const place = { orgId: ORG, taskId: TASK, file: "plan.md" };
    await mkdir(join(root, ORG, TASK, "plan.md", "in-the-way"), {
      recursive: true,
    });

    await expect(copies.write(place, bytesOf("# Plan"))).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );

    await expect(readdir(join(root, ORG, TASK))).resolves.toEqual(["plan.md"]);
    await expect(copies.pathOf(place)).resolves.toBeNull();
  });

  it("refuses as invalid a copy whose name grows too long while it is written", async () => {
    const place = { orgId: ORG, taskId: TASK, file: `${"x".repeat(240)}.md` };

    await expect(copies.write(place, bytesOf("# Plan"))).rejects.toBeInstanceOf(
      ArgumentInvalidException,
    );
  });

  it("refuses as invalid a copy that a file or a folder of the same name is in the way of", async () => {
    await copies.write(
      { orgId: ORG, taskId: TASK, file: "a.md" },
      bytesOf("a"),
    );
    await copies.write(
      { orgId: ORG, taskId: TASK, file: "b.md/c.md" },
      bytesOf("c"),
    );

    await expect(
      copies.write(
        { orgId: ORG, taskId: TASK, file: "a.md/c.md" },
        bytesOf(""),
      ),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);
    await expect(
      copies.write({ orgId: ORG, taskId: TASK, file: "b.md" }, bytesOf("")),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);
  });

  it("removes the organisation's folder with its last task, and keeps it while another task stays", async () => {
    await copies.write(
      { orgId: ORG, taskId: TASK, file: "a.md" },
      bytesOf("a"),
    );
    await copies.write(
      { orgId: ORG, taskId: OTHER_TASK, file: "b.md" },
      bytesOf("b"),
    );

    await copies.removeTask({ orgId: ORG, taskId: TASK });
    await expect(readdir(join(root, ORG))).resolves.toEqual([OTHER_TASK]);

    await copies.removeTask({ orgId: ORG, taskId: OTHER_TASK });
    await expect(readdir(root)).resolves.toEqual([]);
  });

  it("lists no task when it never wrote, and ignores stray files", async () => {
    await expect(copies.kept()).resolves.toEqual([]);

    await mkdir(join(root, ORG), { recursive: true });
    await writeFile(join(root, "stray.txt"), "x");
    await writeFile(join(root, ORG, "stray.txt"), "x");

    await expect(copies.kept()).resolves.toEqual([]);
  });

  it("does nothing on the disk when it is built", async () => {
    await mkdir(legacyFolder, { recursive: true });

    vi.clearAllMocks();

    const built = new NodeMemberDocumentCopiesAdapter({
      root,
      legacyFolder,
      logger,
    });

    expect(built).toBeInstanceOf(NodeMemberDocumentCopiesAdapter);
    expect(rm).not.toHaveBeenCalled();
    expect(mkdir).not.toHaveBeenCalled();
    await expect(stat(legacyFolder)).resolves.toBeDefined();
    await expect(stat(root)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("removes the former member documents folder on its first use", async () => {
    await mkdir(join(legacyFolder, "ab"), { recursive: true });
    await writeFile(join(legacyFolder, "ab", "abcdef"), "cached");

    await copies.read({ orgId: ORG, taskId: TASK, file: "plan.md" });

    await expect.poll(legacyFolderGone).toBe(true);
  });

  it("uses the copies when there is no former member documents folder to remove", async () => {
    const place = { orgId: ORG, taskId: TASK, file: "plan.md" };

    await copies.write(place, bytesOf("# Plan"));

    await expect(copies.read(place)).resolves.toEqual(bytesOf("# Plan"));
    expect(logger.entries).toEqual([]);
  });
});
