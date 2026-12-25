import {
  link,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { KeptDocumentsClient } from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    link: vi.fn(real.link),
    open: vi.fn(real.open),
    writeFile: vi.fn(real.writeFile),
  };
});

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const PLAN = "The whole plan";
const HALF = "The wh";
const FAILED_THEN_WHOLE = {
  first: {
    putBack: [],
    alreadyThere: [],
    failed: [{ path: "plan.md", reason: "unwritable" }],
  },
  left: [],
  second: ["plan.md"],
  files: ["plan.md"],
  text: PLAN,
};

function failure(code: string): Error {
  return Object.assign(new Error(code), { code });
}

describe("KeptDocumentsClient, on a disk that fails half-way", () => {
  let top: string;
  let worktree: string;
  let client: KeptDocumentsClient;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-kept-half-")));
    worktree = join(top, "worktree");
    await mkdir(worktree);
    await writeFile(join(worktree, "plan.md"), PLAN);
    client = new KeptDocumentsClient(join(top, "kept"));
    await client.keep({ worktree, taskId: TASK, paths: ["plan.md"] });
    await rm(join(worktree, "plan.md"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(top, { recursive: true, force: true });
  });

  function putBack() {
    return client.putBack({ worktree, taskId: TASK });
  }

  async function putBackTwice() {
    const first = await putBack();
    const left = await readdir(worktree);
    const second = await putBack();
    return {
      first,
      left,
      second: second?.putBack,
      files: await readdir(worktree),
      text: await readFile(join(worktree, "plan.md"), "utf8"),
    };
  }

  it("leaves no half written document when the disk fills up", async () => {
    vi.mocked(writeFile).mockImplementationOnce(async (path) => {
      if (typeof path !== "string") throw new Error("a path is expected");
      const handle = await open(path, "wx");
      await handle.writeFile(HALF);
      await handle.close();
      throw failure("ENOSPC");
    });

    await expect(putBackTwice()).resolves.toEqual(FAILED_THEN_WHOLE);
  });

  it("never replaces a document written while it puts the kept one back", async () => {
    vi.mocked(link).mockImplementationOnce(async (_staged, file) => {
      await writeFile(file, "Newer plan");
      throw failure("EEXIST");
    });

    await expect(putBack()).resolves.toMatchObject({
      alreadyThere: ["plan.md"],
      failed: [],
    });
    await expect(readFile(join(worktree, "plan.md"), "utf8")).resolves.toBe(
      "Newer plan",
    );
  });

  describe("without hard links", () => {
    beforeEach(() => {
      vi.mocked(link).mockRejectedValue(failure("ENOTSUP"));
    });

    it("puts a document back whole", async () => {
      await expect(putBack()).resolves.toMatchObject({ putBack: ["plan.md"] });

      await expect(readFile(join(worktree, "plan.md"), "utf8")).resolves.toBe(
        PLAN,
      );
      await expect(readdir(worktree)).resolves.toEqual(["plan.md"]);
    });

    it("leaves no half written document when the disk fills up", async () => {
      const real = vi.mocked(open).getMockImplementation();
      vi.mocked(open).mockImplementationOnce(async (...args) => {
        const handle = await (real ?? open)(...args);
        const write = handle.writeFile.bind(handle);
        vi.spyOn(handle, "writeFile").mockImplementationOnce(async () => {
          await write(HALF);
          throw failure("ENOSPC");
        });
        return handle;
      });

      await expect(putBackTwice()).resolves.toEqual(FAILED_THEN_WHOLE);
    });

    it("never replaces a document written while it puts the kept one back", async () => {
      vi.mocked(link).mockImplementationOnce(async (_staged, file) => {
        await writeFile(file, "Newer plan");
        throw failure("ENOTSUP");
      });

      await expect(putBack()).resolves.toMatchObject({
        alreadyThere: ["plan.md"],
      });
      await expect(readFile(join(worktree, "plan.md"), "utf8")).resolves.toBe(
        "Newer plan",
      );
    });
  });
});
