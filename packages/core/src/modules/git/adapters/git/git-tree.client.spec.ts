import {
  GitTreeClient,
  type GitTreeReads,
} from "@repo/core/modules/git/adapters/git/git-tree.client";
import type { RunOutput } from "@repo/core/modules/process/process.service";
import { beforeEach, describe, expect, it, vi } from "vitest";

const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const OBJECT = "aa".repeat(20);
const TEXT = "steps:\n";
const encoder = new TextEncoder();

function ranWith(output: string, code = 0): RunOutput {
  return {
    exit: { code, signal: null, error: null },
    output: encoder.encode(output),
    stderr: new Uint8Array(),
    truncated: false,
    timedOut: false,
  };
}

describe("GitTreeClient", () => {
  const read = vi.fn<GitTreeReads["read"]>();
  let trees: GitTreeClient;

  beforeEach(() => {
    read.mockReset();
    read.mockImplementation(({ args }) =>
      Promise.resolve(
        args[0] === "ls-tree"
          ? ranWith(`100644 blob ${OBJECT}\t.verdikt/flows/ship.yaml\0`)
          : ranWith(`${OBJECT} blob ${String(TEXT.length)}\n${TEXT}\n`),
      ),
    );
    trees = new GitTreeClient({ read });
  });

  function filesAt(commit: string, root = "/repo") {
    return trees.files({
      git: "/usr/bin/git",
      root,
      commit,
      folder: ".verdikt/flows",
      keep: () => true,
      maxBytes: 1024,
    });
  }

  function commandsRun(): (string | undefined)[] {
    return read.mock.calls.map(([{ args }]) => args[0]);
  }

  it("asks git once for what a commit holds, since a commit never changes", async () => {
    const [once, again] = [await filesAt(COMMIT), await filesAt(COMMIT)];

    expect(once).toMatchObject([{ path: "ship.yaml", text: TEXT }]);
    expect(again).toEqual(once);
    expect(commandsRun()).toEqual(["ls-tree", "cat-file"]);
  });

  it("lists another repo again, and reads the contents it already has from memory", async () => {
    await filesAt(COMMIT);
    await filesAt(COMMIT, "/other");

    expect(commandsRun()).toEqual(["ls-tree", "cat-file", "ls-tree"]);
  });

  it("lists again a name that can move to another commit", async () => {
    await filesAt("main");
    await filesAt("main");

    expect(commandsRun()).toEqual(["ls-tree", "cat-file", "ls-tree"]);
  });

  function fileAt(path: string) {
    return trees.file({
      git: "/usr/bin/git",
      root: "/repo",
      commit: COMMIT,
      path,
      maxBytes: 1024,
    });
  }

  it("reads the files asked at the same time with one listing and one read", async () => {
    const other = "bb".repeat(20);
    read.mockImplementation(({ args }) =>
      Promise.resolve(
        args[0] === "ls-tree"
          ? ranWith(
              `100755 blob ${OBJECT}\tscripts/a.sh\0` +
                `100755 blob ${other}\tscripts/b.sh\0`,
            )
          : ranWith(`${OBJECT} blob 1\na\n${other} blob 1\nb\n`),
      ),
    );

    const found = await Promise.all(
      ["scripts/a.sh", "scripts/b.sh", "scripts/a.sh", "scripts/none.sh"].map(
        fileAt,
      ),
    );

    expect(found).toEqual([
      { mode: "file", bytes: encoder.encode("a") },
      { mode: "file", bytes: encoder.encode("b") },
      { mode: "file", bytes: encoder.encode("a") },
      null,
    ]);
    expect(commandsRun()).toEqual(["ls-tree", "cat-file"]);
  });

  it("still tells a folder asked with a file inside it, which git leaves out of the shared listing", async () => {
    read.mockImplementation(({ args }) =>
      Promise.resolve(
        args[0] === "cat-file"
          ? ranWith(`${OBJECT} blob 1\na\n`)
          : ranWith(
              args.includes(":(literal)scripts/a.sh")
                ? `100755 blob ${OBJECT}\tscripts/a.sh\0`
                : `040000 tree ${OBJECT}\tscripts\0`,
            ),
      ),
    );

    await expect(
      Promise.all(["scripts", "scripts/a.sh"].map(fileAt)),
    ).resolves.toMatchObject([{ mode: "other" }, { mode: "file" }]);
  });

  it("reads contents that are too much for one read in smaller ones", async () => {
    const other = "bb".repeat(20);
    const encoded = new TextDecoder();
    read.mockImplementation(({ args }, options) => {
      if (args[0] === "ls-tree") {
        return Promise.resolve(
          ranWith(
            `100755 blob ${OBJECT}\ta.sh\u0000100755 blob ${other}\tb.sh\0`,
          ),
        );
      }
      const asked = encoded.decode(options?.input).trim().split("\n");
      return Promise.resolve(
        asked.length > 1
          ? { ...ranWith(""), truncated: true }
          : ranWith(`${String(asked[0])} blob 1\nx\n`),
      );
    });

    await expect(
      Promise.all(["a.sh", "b.sh"].map(fileAt)),
    ).resolves.toMatchObject([{ mode: "file" }, { mode: "file" }]);
  });

  it("asks again after git failed", async () => {
    read.mockResolvedValueOnce(ranWith("", 128));
    read.mockRejectedValueOnce(new Error("git is gone"));

    await expect(filesAt(COMMIT)).resolves.toBeNull();
    await expect(filesAt(COMMIT)).rejects.toThrow("git is gone");
    await expect(filesAt(COMMIT)).resolves.toHaveLength(1);
  });
});
