import { appendFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { TOKEN_SOURCE_LINES_AT_ONCE } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { ReplyTokens } from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";
import {
  codexMetaLine,
  codexReplyLines,
  codexRolloutIn,
  codexTokenSource,
} from "@repo/core/test-utils/codex-rollout-testing";
import {
  claudeReplyLine,
  claudeTokenSource,
  inMemoryTokenSource,
  readAll,
  readingsOf,
  replyTokens,
} from "@repo/core/test-utils/cost-testing";
import {
  GROK_CONVERSATION,
  grokConversationIn,
  grokTokenSource,
  writeGrokTurns,
} from "@repo/core/test-utils/grok-usage-testing";
import { afterEach, describe, expect, it } from "vitest";

interface Bed {
  source: AgentTokenSource;
  file: string;
  reply: Partial<ReplyTokens>;
  write: (...replies: ReplyTokens[]) => Promise<void>;
  close: () => Promise<void>;
}

const CLAUDE_REPLY: Partial<ReplyTokens> = {
  model: "claude-sonnet-5-6",
  tokens: {
    input: 10,
    cacheRead: 400,
    cacheWriteShort: 20,
    cacheWriteLong: 50,
    output: 90,
  },
  promptTokens: 480,
  webSearches: 2,
  speed: "fast",
  region: "us",
  subagent: "general-purpose",
  skill: "review",
};

const CODEX_REPLY: Partial<ReplyTokens> = {
  model: "gpt-6.2-sol",
  tokens: {
    input: 10,
    cacheRead: 400,
    cacheWriteShort: 70,
    cacheWriteLong: 0,
    output: 90,
  },
  promptTokens: 480,
  webSearches: 2,
  speed: "fast",
};

const GROK_REPLY: Partial<ReplyTokens> = {
  model: "grok-4.7",
  tokens: {
    input: 10,
    cacheRead: 400,
    cacheWriteShort: 70,
    cacheWriteLong: 0,
    output: 90,
  },
  promptTokens: 480,
  subagent: null,
};

async function claude(): Promise<Bed> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-token-source-"));
  const file = join(root, "conversation.jsonl");
  return {
    source: claudeTokenSource(),
    file,
    reply: CLAUDE_REPLY,
    write: (...replies) =>
      appendFile(file, replies.map((reply) => claudeReplyLine(reply)).join("")),
    close: () => rm(root, { recursive: true, force: true }),
  };
}

async function codex(): Promise<Bed> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-token-source-"));
  const file = codexRolloutIn(root);
  return {
    source: codexTokenSource({ CODEX_HOME: root }),
    file,
    reply: CODEX_REPLY,
    write: async (...replies) => {
      await mkdir(dirname(file), { recursive: true });
      await appendFile(
        file,
        [
          codexMetaLine(),
          ...replies.flatMap((reply) => codexReplyLines(reply)),
        ].join(""),
      );
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

async function grok(): Promise<Bed> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-token-source-"));
  const written: ReplyTokens[] = [];
  return {
    source: grokTokenSource(root),
    file: grokConversationIn(root, GROK_CONVERSATION),
    reply: GROK_REPLY,
    write: async (...replies) => {
      written.push(...replies);
      await writeGrokTurns(root, written);
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<Bed> {
  const source = inMemoryTokenSource();
  const file = "/home/ada/conversation.jsonl";
  return Promise.resolve({
    source,
    file,
    reply: CLAUDE_REPLY,
    write: (...replies) => {
      source.write(file, ...replies);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "ClaudeTokenSourceAdapter", agent: "claude", create: claude },
  { name: "CodexTokenSourceAdapter", agent: "codex", create: codex },
  { name: "GrokTokenSourceAdapter", agent: "grok", create: grok },
  {
    name: "InMemoryClaudeTokenSourceAdapter",
    agent: "claude",
    create: inMemory,
  },
])("$name keeps the token source port's contract", ({ agent, create }) => {
  const opened: Bed[] = [];

  async function bed(): Promise<Bed> {
    const created = await create();
    opened.push(created);
    return created;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((one) => one.close()));
  });

  it("says a conversation nobody wrote is missing, and finds it later from the same cursor", async () => {
    const { source, file, write } = await bed();

    const early = await readAll(source, { file });
    await write(replyTokens({ id: `${agent}:msg_1` }));
    const later = await readAll(source, { file, cursor: early.cursor });

    expect(early).toEqual({
      replies: [],
      unread: null,
      missing: "file-gone",
      lastToldAt: null,
      cursor: null,
      more: false,
    });
    expect(later.replies).toEqual([replyTokens({ id: `${agent}:msg_1` })]);
  });

  it("reads each reply with its counts, its time, its model and what changes its price", async () => {
    const { source, file, write, reply: told } = await bed();
    const reply = replyTokens({ id: `${agent}:msg_1`, ...told });
    await write(reply);

    await expect(readAll(source, { file })).resolves.toMatchObject({
      replies: [reply],
      unread: null,
      missing: null,
      more: false,
    });
  });

  it("finds no file for a session its agent wrote nothing about", async () => {
    const { source } = await bed();

    await expect(
      source.conversationFilesOf([
        { sessionId: "nobody", startedAt: new Date("2026-12-24T09:00:00Z") },
      ]),
    ).resolves.toEqual(new Map());
  });

  it("goes on from its cursor, and reads nothing twice", async () => {
    const { source, file, write } = await bed();
    await write(replyTokens({ id: `${agent}:msg_1` }));
    const first = await readAll(source, { file });
    await write(replyTokens({ id: `${agent}:msg_2` }));

    const second = await readAll(source, { file, cursor: first.cursor });
    const third = await readAll(source, { file, cursor: second.cursor });

    expect(second.replies.map(({ id }) => id)).toEqual([`${agent}:msg_2`]);
    expect(third.replies).toEqual([]);
  });

  it("says when the last reply of the conversation was said, those of earlier readings included", async () => {
    const { source, file, write } = await bed();
    const last = new Date("2026-12-24T10:00:00.000Z");
    await write(
      replyTokens({ id: `${agent}:msg_1`, at: last }),
      replyTokens({ id: `${agent}:msg_2` }),
    );
    const first = await readAll(source, { file });

    const second = await readAll(source, { file, cursor: first.cursor });

    expect(first.lastToldAt).toEqual(last);
    expect(second).toMatchObject({ replies: [], lastToldAt: last });
  });

  it("reads a long conversation a part at a time, and says when more is left", async () => {
    const { source, file, write } = await bed();
    const ids = Array.from(
      { length: TOKEN_SOURCE_LINES_AT_ONCE + 1 },
      (_, index) => `${agent}:msg_${String(index)}`,
    );
    await write(...ids.map((id) => replyTokens({ id })));

    const readings = await readingsOf(source, { file });
    const [first] = readings;
    const rest = await readAll(source, { file, cursor: first?.cursor });

    expect(readings.length).toBeGreaterThan(1);
    expect(readings.map(({ more }) => more)).toEqual(
      readings.map((_, index) => index < readings.length - 1),
    );
    expect(
      readings.flatMap(({ replies }) => replies.map(({ id }) => id)),
    ).toEqual(ids);
    expect(rest.replies.map(({ id }) => id)).toEqual(
      ids.slice(first?.replies.length),
    );
  });
});
