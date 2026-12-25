import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemorySkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/in-memory-skill-use-file.adapter";
import { NodeSkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/node-skill-use-file.adapter";
import type { SkillUseFilePort } from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import { afterEach, describe, expect, it } from "vitest";

interface Bed {
  file: SkillUseFilePort;
  write: (text: string) => Promise<void>;
  text: () => Promise<string>;
  close: () => Promise<void>;
}

async function onDisk(): Promise<Bed> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-skill-use-file-"));
  const path = join(root, "skill-uses.jsonl");
  return {
    file: new NodeSkillUseFileAdapter(path),
    write: (text) => writeFile(path, text),
    text: () => readFile(path, "utf8"),
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<Bed> {
  const file = new InMemorySkillUseFileAdapter();
  return Promise.resolve({
    file,
    write: (text) => {
      file.write(text);
      return Promise.resolve();
    },
    text: () => Promise.resolve(file.text()),
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeSkillUseFileAdapter", create: onDisk },
  { name: "InMemorySkillUseFileAdapter", create: inMemory },
])("$name keeps the skill use file port's contract", ({ create }) => {
  const opened: Bed[] = [];

  async function bed(): Promise<Bed> {
    const created = await create();
    opened.push(created);
    return created;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((one) => one.close()));
  });

  it("reads nothing from a file never written", async () => {
    const { file } = await bed();

    await expect(file.readFrom(0, 10)).resolves.toEqual([]);
  });

  it("adds each line at the end, ended by a line break, and reads each with the byte it ends at", async () => {
    const { file, text } = await bed();

    await file.append('{"skill":"a"}');
    await file.append('{"skill":"é"}');

    await expect(text()).resolves.toBe('{"skill":"a"}\n{"skill":"é"}\n');
    await expect(file.readFrom(0, 10)).resolves.toEqual([
      { text: '{"skill":"a"}', end: 14 },
      { text: '{"skill":"é"}', end: 29 },
    ]);
  });

  it("reads from a byte offset, at most the lines it is asked for", async () => {
    const { file } = await bed();
    for (const skill of ["a", "b", "c", "d"]) {
      await file.append(skill);
    }

    await expect(file.readFrom(2, 2)).resolves.toEqual([
      { text: "b", end: 4 },
      { text: "c", end: 6 },
    ]);
    await expect(file.readFrom(8, 2)).resolves.toEqual([]);
  });

  it("leaves out a last line that is not complete yet", async () => {
    const { file, write } = await bed();
    await write('{"skill":"a"}\n{"skill":');

    await expect(file.readFrom(0, 10)).resolves.toEqual([
      { text: '{"skill":"a"}', end: 14 },
    ]);
  });

  it("starts a new line after a last line a stop cut, which stays a line of its own", async () => {
    const { file, write, text } = await bed();
    await write('{"skill":"a"}\n{"skill":');

    await file.append('{"skill":"b"}');

    await expect(text()).resolves.toBe(
      '{"skill":"a"}\n{"skill":\n{"skill":"b"}\n',
    );
    await expect(file.readFrom(14, 10)).resolves.toEqual([
      { text: '{"skill":', end: 24 },
      { text: '{"skill":"b"}', end: 38 },
    ]);
  });

  it("starts a new line after a file that holds one byte", async () => {
    const { file, write, text } = await bed();
    await write("{");

    await file.append("a");

    await expect(text()).resolves.toBe("{\na\n");
  });

  it("reads whole lines longer than what it reads at once, whatever character falls across", async () => {
    const { file } = await bed();
    const long = ["a", "aa", "é"].map((start) => start + "é".repeat(70_000));
    for (const line of [...long, "last"]) {
      await file.append(line);
    }

    const read = await file.readFrom(0, 10);

    expect(read.map(({ text }) => text)).toEqual([...long, "last"]);
    expect(read.at(-1)?.end).toBe(
      Buffer.byteLength([...long, "last", ""].join("\n")),
    );
    await expect(file.readFrom(read[0]?.end ?? 0, 1)).resolves.toEqual([
      read[1],
    ]);
  });

  it("keeps lines added at once in the order they were asked", async () => {
    const { file } = await bed();
    const skills = Array.from({ length: 40 }, (_, index) => `skill-${index}`);

    await Promise.all(skills.map((skill) => file.append(skill)));

    const read = await file.readFrom(0, 100);
    expect(read.map((line) => line.text)).toEqual(skills);
  });
});

describe("NodeSkillUseFileAdapter", () => {
  it("fails a read it cannot make for another reason than a missing file", async () => {
    const root = await mkdtemp(join(tmpdir(), "verdikt-skill-use-file-"));
    await writeFile(join(root, "a-file"), "");
    const file = new NodeSkillUseFileAdapter(
      join(root, "a-file", "skill-uses.jsonl"),
    );

    await expect(file.readFrom(0, 10)).rejects.toThrow(/ENOTDIR/);
    await rm(root, { recursive: true, force: true });
  });

  it("makes the folder of the file, and goes on after a line it could not write", async () => {
    const root = await mkdtemp(join(tmpdir(), "verdikt-skill-use-file-"));
    const folder = join(root, "data", "host");
    const file = new NodeSkillUseFileAdapter(join(folder, "skill-uses.jsonl"));
    await writeFile(join(root, "data"), "");

    await expect(file.append("lost")).rejects.toThrow(/ENOTDIR|EEXIST/);
    await rm(join(root, "data"));
    await file.append("kept");

    await expect(file.readFrom(0, 10)).resolves.toEqual([
      { text: "kept", end: 5 },
    ]);
    await rm(root, { recursive: true, force: true });
  });
});
