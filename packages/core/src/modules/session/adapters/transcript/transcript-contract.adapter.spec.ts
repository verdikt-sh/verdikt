import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { NodeTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/node-transcript.adapter";
import type { TranscriptPort } from "@repo/core/modules/session/adapters/transcript/transcript.port";
import { afterEach, describe, expect, it } from "vitest";

interface Bed {
  transcript: TranscriptPort;
  file: string;
  append: (text: string) => Promise<void>;
  close: () => Promise<void>;
}

async function onDisk(): Promise<Bed> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-transcript-"));
  const file = join(root, "conversation.jsonl");
  return {
    transcript: new NodeTranscriptAdapter(),
    file,
    append: (text) => appendFile(file, text),
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<Bed> {
  const transcript = new InMemoryTranscriptAdapter();
  const file = "/home/ada/.claude/projects/app/conversation.jsonl";
  return Promise.resolve({
    transcript,
    file,
    append: (text) => {
      transcript.append(file, text);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeTranscriptAdapter", create: onDisk },
  { name: "InMemoryTranscriptAdapter", create: inMemory },
])("$name keeps the transcript port's contract", ({ create }) => {
  const opened: Bed[] = [];

  async function bed(): Promise<Bed> {
    const created = await create();
    opened.push(created);
    return created;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((one) => one.close()));
  });

  it("reads no line of a transcript not written yet", async () => {
    const { transcript, file } = await bed();

    await expect(
      transcript.linesFrom({ file, offset: 0, maxLines: 10 }),
    ).resolves.toEqual([]);
  });

  it("reads the whole lines from an offset, with where each ends, and leaves a line still being written for later", async () => {
    const { transcript, file, append } = await bed();
    await append('{"a":1}\n{"b":2}\n{"c":');

    const first = await transcript.linesFrom({ file, offset: 0, maxLines: 1 });
    const rest = await transcript.linesFrom({
      file,
      offset: first.at(-1)?.end ?? 0,
      maxLines: 10,
    });
    await append("3}\n");
    const last = await transcript.linesFrom({
      file,
      offset: rest.at(-1)?.end ?? 0,
      maxLines: 10,
    });

    expect(first).toEqual([{ text: '{"a":1}', end: 8 }]);
    expect(rest).toEqual([{ text: '{"b":2}', end: 16 }]);
    expect(last).toEqual([{ text: '{"c":3}', end: 24 }]);
  });

  it("reads the last whole lines of a transcript within a size, and none of one not written yet", async () => {
    const { transcript, file, append } = await bed();
    await expect(transcript.lastLines({ file, maxBytes: 16 })).resolves.toEqual(
      [],
    );
    await append('{"a":1}\n{"b":2}\n{"c":3}\n');

    await expect(
      transcript.lastLines({ file, maxBytes: 100 }),
    ).resolves.toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
    await expect(transcript.lastLines({ file, maxBytes: 16 })).resolves.toEqual(
      ['{"b":2}', '{"c":3}'],
    );
    await expect(transcript.lastLines({ file, maxBytes: 15 })).resolves.toEqual(
      ['{"c":3}'],
    );
    await expect(transcript.lastLines({ file, maxBytes: 3 })).resolves.toEqual(
      [],
    );
  });
});
