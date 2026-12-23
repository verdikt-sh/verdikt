import { GitTreeClient } from "@repo/core/modules/git/adapters/git/git-tree.client";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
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
  const read = vi.fn<(invocation: GitReadInvocation) => Promise<RunOutput>>();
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

  it("asks again after git failed", async () => {
    read.mockResolvedValueOnce(ranWith("", 128));
    read.mockRejectedValueOnce(new Error("git is gone"));

    await expect(filesAt(COMMIT)).resolves.toBeNull();
    await expect(filesAt(COMMIT)).rejects.toThrow("git is gone");
    await expect(filesAt(COMMIT)).resolves.toHaveLength(1);
  });
});
