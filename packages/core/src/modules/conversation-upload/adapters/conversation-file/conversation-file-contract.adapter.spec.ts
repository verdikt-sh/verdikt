import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ConversationFilePort } from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import { InMemoryConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/in-memory-conversation-file.adapter";
import { NodeConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/node-conversation-file.adapter";
import { afterEach, describe, expect, it } from "vitest";

interface Bed {
  files: ConversationFilePort;
  path: (name: string) => string;
  write: (name: string, text: string) => Promise<void>;
  append: (name: string, text: string) => Promise<void>;
  close: () => Promise<void>;
}

const encoder = new TextEncoder();

function inMemoryPath(name: string): string {
  return `/conversations/${name}`;
}

async function onDisk(): Promise<Bed> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-conversation-file-"));
  const path = (name: string): string => join(root, name);
  return {
    files: new NodeConversationFileAdapter(),
    path,
    write: (name, text) => writeFile(path(name), text),
    append: (name, text) => appendFile(path(name), text),
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<Bed> {
  const files = new InMemoryConversationFileAdapter();
  const path = inMemoryPath;
  return Promise.resolve({
    files,
    path,
    write: (name, text) => {
      files.write(path(name), encoder.encode(text));
      return Promise.resolve();
    },
    append: (name, text) => {
      files.append(path(name), encoder.encode(text));
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeConversationFileAdapter", create: onDisk },
  { name: "InMemoryConversationFileAdapter", create: inMemory },
])("$name keeps the conversation file port's contract", ({ create }) => {
  const opened: Bed[] = [];

  async function bed(): Promise<Bed> {
    const created = await create();
    opened.push(created);
    return created;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((created) => created.close()));
  });

  it("gives the size of a file as it grows", async () => {
    const { files, path, write, append } = await bed();
    await write("a.jsonl", "{}\n");
    const before = await files.size(path("a.jsonl"));
    await append("a.jsonl", '{"a":1}\n');

    expect(before).toBe(3);
    expect(await files.size(path("a.jsonl"))).toBe(11);
  });

  it("gives no size for a file that is not there", async () => {
    const { files, path } = await bed();

    expect(await files.size(path("missing.jsonl"))).toBeNull();
  });

  it("reads a range of bytes, and stops at the end of the file", async () => {
    const { files, path, write } = await bed();
    await write("a.jsonl", "0123456789");

    expect(
      new TextDecoder().decode(
        await files.read(path("a.jsonl"), { start: 2, length: 5 }),
      ),
    ).toBe("23456");
    expect(
      new TextDecoder().decode(
        await files.read(path("a.jsonl"), { start: 7, length: 10 }),
      ),
    ).toBe("789");
  });

  it("removes a file once, and says nothing when it is already gone", async () => {
    const { files, path, write } = await bed();
    await write("a.jsonl", "{}\n");

    await files.remove(path("a.jsonl"));
    await files.remove(path("a.jsonl"));

    expect(await files.size(path("a.jsonl"))).toBeNull();
  });

  it("fails to read a file that is not there", async () => {
    const { files, path } = await bed();

    await expect(
      files.read(path("missing.jsonl"), { start: 0, length: 1 }),
    ).rejects.toThrow(/missing\.jsonl/);
  });
});
