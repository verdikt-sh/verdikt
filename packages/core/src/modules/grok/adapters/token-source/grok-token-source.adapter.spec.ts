import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { readAll } from "@repo/core/test-utils/cost-testing";
import {
  GROK_CONVERSATION,
  grokConversationIn,
  grokProjectsIn,
  grokTokenSource,
  grokUsageIn,
  writeGrokUsage,
} from "@repo/core/test-utils/grok-usage-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TURN = "44425875-0c39-4d70-962c-5b2f071702a5";
const CHILD = "48d7c12e-a636-4795-94c6-3ee04c3b973c";
const FIRST = "2026-12-28T10:41:07.835393+00:00";
const LATER = "2026-12-28T10:42:07.835393+00:00";

const COUNTS = {
  inputTokens: 54_020,
  outputTokens: 63,
  cachedReadTokens: 28_928,
  cacheCreationTokens: 0,
  reasoningTokens: 32,
  totalTokens: 54_083,
  modelCalls: 2,
};

const NOTHING = {
  inputTokens: 0,
  outputTokens: 0,
  cachedReadTokens: 0,
  cacheCreationTokens: 0,
  modelCalls: 0,
};

function turn(turnId: string, given: Record<string, unknown> = {}): unknown {
  return {
    turnNumber: 1,
    endedAt: FIRST,
    turnId,
    ...COUNTS,
    primaryModelId: "grok-4.6",
    modelUsage: { "grok-4.6": COUNTS },
    ...given,
  };
}

function emptyTurn(turnId: string, endedAt = FIRST): unknown {
  return { turnNumber: 1, endedAt, turnId, ...NOTHING };
}

describe("GrokTokenSourceAdapter", () => {
  let home: string;
  let file: string;
  let source: ReturnType<typeof grokTokenSource>;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "verdikt-grok-tokens-"));
    file = grokConversationIn(home, GROK_CONVERSATION);
    source = grokTokenSource();
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("takes the cached tokens out of the input, leaves the reasoning in the output, and spreads the prompt of a turn over its calls", async () => {
    await writeGrokUsage(home, [turn(TURN)]);

    const { replies } = await readAll(source, { file });

    expect(replies).toEqual([
      {
        id: `grok:${TURN}`,
        at: new Date("2026-12-28T10:41:07.835Z"),
        model: "grok-4.6",
        tokens: {
          input: 25_092,
          cacheRead: 28_928,
          cacheWriteShort: 0,
          cacheWriteLong: 0,
          output: 63,
        },
        promptTokens: 27_010,
        webSearches: 0,
        speed: "standard",
        region: null,
        subagent: null,
        subagentSince: null,
        skill: null,
      },
    ]);
  });

  it("gives one reply for each model of a turn", async () => {
    await writeGrokUsage(home, [
      turn(TURN, {
        modelUsage: { "composer-2.5": COUNTS, "grok-4.6": COUNTS },
      }),
    ]);

    const { replies } = await readAll(source, { file });

    expect(replies.map(({ id, model }) => [id, model])).toEqual([
      [`grok:${TURN}:composer-2.5`, "composer-2.5"],
      [`grok:${TURN}`, "grok-4.6"],
    ]);
  });

  it("counts a subagent apart, and an interrupted turn by the entry that holds its counts", async () => {
    await writeGrokUsage(home, [
      turn(`usage:${CHILD}:135:0:1798455283685`),
      emptyTurn(TURN),
      turn(`usage:${TURN}`),
    ]);

    const { replies } = await readAll(source, { file });

    expect(replies.map(({ id, subagent }) => [id, subagent])).toEqual([
      [`grok:usage:${CHILD}:135:0:1798455283685`, CHILD],
      [`grok:usage:${TURN}`, null],
    ]);
  });

  it("takes a turn without a model call as told, and one Grok never finished as not", async () => {
    await writeGrokUsage(home, [
      emptyTurn(TURN),
      emptyTurn(`unfinished:${CHILD}`, LATER),
    ]);

    await expect(readAll(source, { file })).resolves.toMatchObject({
      replies: [],
      unread: null,
      lastToldAt: new Date("2026-12-28T10:41:07.835Z"),
    });
  });

  it("says when a turn has a form it does not know, at each reading", async () => {
    const at = new Date("2026-12-28T10:42:07.835Z");
    await writeGrokUsage(home, [
      turn(TURN),
      { turnId: CHILD, endedAt: LATER, tokens: 3 },
    ]);

    const first = await readAll(source, { file });
    const second = await readAll(source, { file, cursor: first.cursor });

    expect(first.replies).toHaveLength(1);
    expect(first.unread).toEqual({ from: at, to: at, agentVersion: null });
    expect(second).toMatchObject({ replies: [], unread: first.unread });
  });

  it("says when the whole file has a form it does not know, and fails on one that is half written", async () => {
    await writeGrokUsage(home, []);
    await writeFile(grokUsageIn(home, GROK_CONVERSATION), '{"usage":[]}');
    await expect(readAll(source, { file })).resolves.toMatchObject({
      unread: { from: null, to: null },
    });

    await writeFile(grokUsageIn(home, GROK_CONVERSATION), '{"turns":[');
    await expect(readAll(source, { file })).rejects.toThrow(SyntaxError);
  });

  it("reads the turns again from the first when the file no longer holds the last one it read", async () => {
    await writeGrokUsage(home, [turn(TURN), turn(CHILD)]);
    const { cursor } = await readAll(source, { file });
    await writeGrokUsage(home, [turn(CHILD), turn(`usage:${TURN}`)]);

    const { replies } = await readAll(source, { file, cursor });

    expect(replies).toHaveLength(2);
  });

  it("does not take a conversation whose counts are not written for one that is gone", async () => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "");

    await expect(readAll(source, { file })).resolves.toMatchObject({
      replies: [],
      missing: null,
      unread: null,
    });
  });

  it("finds the counts of a step by the id its session gave the conversation", async () => {
    await writeGrokUsage(home, [turn(TURN)]);
    const startedAt = new Date(FIRST);

    const files = await source.conversationFilesOf(
      [
        { sessionId: GROK_CONVERSATION, startedAt },
        { sessionId: CHILD, startedAt },
      ],
      [grokProjectsIn(join(home, "other")), grokProjectsIn(home)],
    );

    expect([...files.keys()]).toEqual([GROK_CONVERSATION]);
    const found = files.get(GROK_CONVERSATION) ?? "";
    await expect(readAll(source, { file: found })).resolves.toMatchObject({
      replies: [{ id: `grok:${TURN}` }],
    });
  });
});
