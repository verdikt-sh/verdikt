import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemorySecretFileAdapter } from "@repo/core/modules/flow-secret/adapters/secret-file/in-memory-secret-file.adapter";
import { NodeSecretFileAdapter } from "@repo/core/modules/flow-secret/adapters/secret-file/node-secret-file.adapter";
import type { SecretFilePort } from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import { afterEach, describe, expect, it } from "vitest";

const TEXT = 'SLACK_BOT_TOKEN="xoxb-12345678"\n';
const folders: string[] = [];

async function nodeFile(): Promise<SecretFilePort> {
  const folder = await mkdtemp(join(tmpdir(), "verdikt-secret-file-"));
  folders.push(folder);
  return new NodeSecretFileAdapter(join(folder, "verdikt", "secrets.env"));
}

afterEach(async () => {
  await Promise.all(
    folders
      .splice(0)
      .map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

describe.each([
  ["NodeSecretFileAdapter", nodeFile],
  [
    "InMemorySecretFileAdapter",
    () => Promise.resolve(new InMemorySecretFileAdapter()),
  ],
] as const)("%s", (_name, create) => {
  it("reads no file before the first write, then the text written", async () => {
    const file = await create();

    await expect(file.read()).resolves.toBeNull();
    await file.write(TEXT);

    await expect(file.read()).resolves.toBe(TEXT);
  });

  it("replaces the text, whether or not there is a file", async () => {
    const file = await create();
    await file.replace(TEXT);
    await expect(file.read()).resolves.toBe(TEXT);

    await file.replace("OTHER=1\n");

    await expect(file.read()).resolves.toBe("OTHER=1\n");
  });

  it("names where the file lives, ending in secrets.env", async () => {
    expect((await create()).location()).toMatch(/\/verdikt\/secrets\.env$/u);
  });
});

describe("NodeSecretFileAdapter on disk", () => {
  it("writes a file only its owner can read, in a folder only its owner can open", async () => {
    const file = await nodeFile();

    await file.write(TEXT);

    const kept = await stat(file.location());
    expect(kept.mode & 0o777).toBe(0o600);
    expect((await stat(join(file.location(), ".."))).mode & 0o777).toBe(0o700);
  });

  it("tightens a folder that was open to others, and leaves no copy behind when it cannot write", async () => {
    const file = await nodeFile();
    const folder = join(file.location(), "..");
    await mkdir(folder, { mode: 0o755 });
    await chmod(folder, 0o755);
    await mkdir(file.location());

    await expect(file.write(TEXT)).rejects.toThrow(/EISDIR/u);

    expect((await stat(folder)).mode & 0o777).toBe(0o700);
    expect(await readdir(folder)).toEqual(["secrets.env"]);
  });

  it("sets each file it replaces aside whole, over no earlier one", async () => {
    const file = await nodeFile();
    await file.write("first");

    await file.replace("second");
    await file.replace("third");

    await expect(readFile(file.location(), "utf8")).resolves.toBe("third");
    await expect(
      readFile(`${file.location()}.unreadable`, "utf8"),
    ).resolves.toBe("first");
    await expect(
      readFile(`${file.location()}.unreadable-2`, "utf8"),
    ).resolves.toBe("second");
  });

  it("leaves the file as it was when the next one cannot be written", async () => {
    const file = await nodeFile();
    await file.write(TEXT);
    const folder = join(file.location(), "..");
    await mkdir(`${file.location()}.${String(process.pid)}.tmp`);

    await expect(file.replace("OTHER=1\n")).rejects.toThrow(/EISDIR|EPERM/u);

    await expect(file.read()).resolves.toBe(TEXT);
    expect(await readdir(folder)).not.toContain("secrets.env.unreadable");
  });
});
