import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { assertBuilt, runCli } from "./built-server";

const DOCUMENT = "0195f0c4-5b7a-7000-8000-000000000001/ab/abcdef";

const CHUNK = "conversations/0195f0c4-5b7a-7000-8000-000000000001/a-copy/0_ab";

const NO_DATABASE = "postgres://nobody@127.0.0.1:1/unused";

async function write(blob: {
  root: string;
  key: string;
  text: string;
}): Promise<void> {
  const path = join(blob.root, blob.key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, blob.text);
}

describe("node dist/cli.js copy-blobs", () => {
  let directory: string;
  let source: string;
  let target: string;

  function copy(): ReturnType<typeof runCli> {
    return runCli({
      databaseUrl: NO_DATABASE,
      args: [
        "copy-blobs",
        "--from",
        `disk:${source}`,
        "--to",
        `disk:${target}`,
      ],
    });
  }

  beforeAll(async () => {
    assertBuilt();
    directory = await mkdtemp(join(tmpdir(), "verdikt-copy-blobs-"));
    source = join(directory, "from");
    target = join(directory, "to");
    await write({ root: source, key: DOCUMENT, text: "# Plan" });
    await write({ root: source, key: CHUNK, text: "a chunk" });
    await write({
      root: source,
      key: `${DOCUMENT}.0a1b.tmp`,
      text: "half written",
    });
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("copies every blob of one folder to another without a database, then skips them on a second run", async () => {
    const first = await copy();
    const second = await copy();

    expect(first).toMatchObject({
      code: 0,
      stdout: "2 blobs: 2 copied, 0 skipped, 0 failed.\n",
    });
    expect(second).toMatchObject({
      code: 0,
      stdout: "2 blobs: 0 copied, 2 skipped, 0 failed.\n",
    });
    await expect(readFile(join(target, DOCUMENT), "utf8")).resolves.toBe(
      "# Plan",
    );
    await expect(readFile(join(target, CHUNK), "utf8")).resolves.toBe(
      "a chunk",
    );
  });

  it("refuses a folder that does not exist, with code 1", async () => {
    const run = await runCli({
      databaseUrl: NO_DATABASE,
      args: [
        "copy-blobs",
        "--from",
        `disk:${join(directory, "typo")}`,
        "--to",
        `disk:${target}`,
      ],
    });

    expect(run).toMatchObject({ code: 1, stdout: "" });
    expect(run.stderr).toContain("the blob store cannot read");
  });
});
