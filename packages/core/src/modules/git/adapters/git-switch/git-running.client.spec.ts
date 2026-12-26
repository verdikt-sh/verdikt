import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GitRunningClient } from "@repo/core/modules/git/adapters/git-switch/git-running.client";
import type { RunOutput } from "@repo/core/modules/process/process.service";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

function printed(output: string, code = 0): RunOutput {
  return {
    exit: { code, signal: null, error: null },
    output: new TextEncoder().encode(output),
    stderr: new Uint8Array(),
    truncated: false,
    timedOut: false,
  };
}

describe("GitRunningClient", () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "git-running-")));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function atWork(
    listings: (RunOutput | null)[],
    folders: RunOutput | null,
  ): Promise<boolean> {
    const left = [...listings];
    return new GitRunningClient({
      tool: (command) =>
        Promise.resolve(
          command === "/bin/ps" ? (left.shift() ?? null) : folders,
        ),
    }).isAtWork(root);
  }

  it("sees a git in the folder, or below it", async () => {
    const listing = printed("  12 /usr/bin/git\n  13 zsh\n");

    await expect(atWork([listing], printed(`p12\nn${root}\n`))).resolves.toBe(
      true,
    );
    await expect(
      atWork([listing], printed(`p12\nn${root}/packages\n`)),
    ).resolves.toBe(true);
  });

  it("leaves out no git at all, and a git of another folder", async () => {
    await expect(atWork([printed("  13 zsh\n")], null)).resolves.toBe(false);
    await expect(
      atWork([printed("  12 git\n")], printed(`p12\nn${root}-2\n`)),
    ).resolves.toBe(false);
  });

  it("leaves out a git that ended before its folder was read", async () => {
    await expect(
      atWork([printed("  12 git\n"), printed("  13 zsh\n")], printed("", 1)),
    ).resolves.toBe(false);
  });

  it("counts a git still there whose folder cannot be read", async () => {
    const listing = printed("  12 git\n");

    await expect(atWork([listing, listing], printed("", 1))).resolves.toBe(
      true,
    );
    await expect(atWork([listing, null], null)).resolves.toBe(true);
  });

  it("says yes when the processes cannot be listed", async () => {
    await expect(atWork([null], null)).resolves.toBe(true);
    await expect(atWork([printed("", 1)], null)).resolves.toBe(true);
  });
});
