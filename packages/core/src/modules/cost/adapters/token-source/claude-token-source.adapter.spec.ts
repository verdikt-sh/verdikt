import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TOKEN_SOURCE_LINES_AT_ONCE } from "@repo/core/modules/cost/adapters/token-source/token-source.port";
import {
  callLines,
  compactedLine,
  jsonLine,
  linesOfCall,
} from "@repo/core/test-utils/claude-compaction-testing";
import {
  claudeReplyLine,
  claudeTokenSource,
  readAll,
  readingsOf,
  replyTokens,
} from "@repo/core/test-utils/cost-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const AT = "2026-12-10T09:00:05.000Z";

function line(fields: Record<string, unknown>): string {
  return `${JSON.stringify({ type: "assistant", timestamp: AT, ...fields })}\n`;
}

function searchAskedLine(toolUseId: string): string {
  return line({
    attributionAgent: "general-purpose",
    message: {
      id: "msg_1",
      model: "claude-opus-5-6",
      content: [
        { type: "tool_use", id: toolUseId, name: "WebSearch", input: {} },
      ],
      usage: { input_tokens: 10, output_tokens: 5 },
    },
  });
}

function searchAnsweredLine(
  toolUseId: string,
  {
    content,
    searchCount,
    isError,
  }: { content: string; searchCount?: number; isError?: boolean },
): string {
  return jsonLine({
    type: "user",
    timestamp: "2026-12-10T09:00:09.000Z",
    version: "2.1.358",
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: toolUseId,
          content,
          is_error: isError,
        },
      ],
    },
    toolUseResult:
      searchCount === undefined ? undefined : { query: "q", searchCount },
  });
}

describe("ClaudeTokenSourceAdapter", () => {
  const claude = claudeTokenSource();
  let root: string;
  let file: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-claude-tokens-"));
    file = join(root, "conversation.jsonl");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("waits for the end of a line still being written", async () => {
    const second = claudeReplyLine(replyTokens({ id: "claude:msg_2" }));
    await writeFile(
      file,
      `${claudeReplyLine(replyTokens({ id: "claude:msg_1" }))}${second.slice(0, 40)}`,
    );
    const half = await readAll(claude, { file });
    await appendFile(file, second.slice(40));
    const whole = await readAll(claude, { file, cursor: half.cursor });

    expect(half.replies.map(({ id }) => id)).toEqual(["claude:msg_1"]);
    expect(half.unread).toBeNull();
    expect(whole.replies.map(({ id }) => id)).toEqual(["claude:msg_2"]);
  });

  it("reads the subagents beside the conversation, those of a subagent included, each from its own place", async () => {
    const folder = join(root, "conversation", "subagents");
    await mkdir(join(folder, "deeper"), { recursive: true });
    await writeFile(file, claudeReplyLine(replyTokens({ id: "claude:msg_1" })));
    await writeFile(
      join(folder, "agent-a1.jsonl"),
      claudeReplyLine(replyTokens({ id: "claude:msg_2" })),
    );
    await writeFile(join(folder, "agent-a1.meta.json"), "{}");
    const first = await readAll(claude, { file });
    await writeFile(
      join(folder, "deeper", "agent-b2.jsonl"),
      claudeReplyLine(replyTokens({ id: "claude:msg_3" })),
    );
    const second = await readAll(claude, { file, cursor: first.cursor });

    expect(first.replies.map(({ id, subagent }) => [id, subagent])).toEqual([
      ["claude:msg_1", null],
      ["claude:msg_2", "a1"],
    ]);
    expect(second.replies.map(({ id, subagent }) => [id, subagent])).toEqual([
      ["claude:msg_3", "b2"],
    ]);
  });

  it("shares the lines of one reading between the conversation and its subagents, and leaves the rest for the next ones", async () => {
    const folder = join(root, "conversation", "subagents");
    await mkdir(folder, { recursive: true });
    const linesOfEach = (TOKEN_SOURCE_LINES_AT_ONCE * 2) / 5;
    const files = [
      file,
      ...["a1", "b2", "c3", "d4"].map((id) =>
        join(folder, `agent-${id}.jsonl`),
      ),
    ];
    const ids = files.map((_, at) =>
      Array.from(
        { length: linesOfEach },
        (__, index) => `claude:msg_${String(at)}_${String(index)}`,
      ),
    );
    await Promise.all(
      files.map((path, at) =>
        writeFile(
          path,
          (ids[at] ?? [])
            .map((id) => claudeReplyLine(replyTokens({ id })))
            .join(""),
        ),
      ),
    );

    const readings = await readingsOf(claude, { file });

    expect(readings.map(({ replies }) => replies.length)).toEqual([
      TOKEN_SOURCE_LINES_AT_ONCE,
      TOKEN_SOURCE_LINES_AT_ONCE,
      0,
    ]);
    expect(
      readings.flatMap(({ replies }) => replies.map(({ id }) => id)),
    ).toEqual(ids.flat());
  });

  it("counts a cache write with no lifetime as a short one, and a usage with no speed as the standard one", async () => {
    await writeFile(
      file,
      line({
        message: {
          id: "msg_1",
          model: "claude-opus-5-6",
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            cache_creation_input_tokens: 70,
          },
        },
      }),
    );

    const { replies } = await readAll(claude, { file });

    expect(replies).toMatchObject([
      {
        tokens: { cacheRead: 0, cacheWriteShort: 70, cacheWriteLong: 0 },
        promptTokens: 80,
        speed: "standard",
        region: null,
      },
    ]);
  });

  it("leaves out the errors Claude Code writes as replies", async () => {
    await writeFile(
      file,
      [
        line({ message: { id: "x", model: "<synthetic>" } }),
        line({ isApiErrorMessage: true, message: { id: "y" } }),
      ].join(""),
    );

    await expect(readAll(claude, { file })).resolves.toMatchObject({
      replies: [],
      unread: null,
    });
  });

  it("reads the replies it can, and says from when to when it could not read the others", async () => {
    const later = "2026-12-10T09:30:00.000Z";
    const strange = { message: { id: "x", model: "claude-opus-5-6" } };
    await writeFile(
      file,
      [
        line({ ...strange, version: "3.0.0" }),
        claudeReplyLine(replyTokens({ id: "claude:msg_1" })),
        `{"type":"user","text":"the \\"assistant\\" said"}\n`,
        `not json, the "assistant"\n`,
      ].join(""),
    );
    const first = await readAll(claude, { file });
    await appendFile(
      file,
      line({ message: { model: 7 }, version: "3.0.1", timestamp: later }),
    );
    const second = await readAll(claude, { file, cursor: first.cursor });
    const nothingNew = await readAll(claude, { file, cursor: second.cursor });

    expect(first.replies.map(({ id }) => id)).toEqual(["claude:msg_1"]);
    expect(first.unread).toEqual({
      from: new Date(AT),
      to: new Date(AT),
      agentVersion: "3.0.0",
    });
    expect(second.unread).toEqual({
      from: new Date(AT),
      to: new Date(later),
      agentVersion: "3.0.1",
    });
    expect(nothingNew.unread).toEqual(second.unread);
  });

  it("says since when replies could not be read, whatever the order of the files of the subagents", async () => {
    const earlier = "2026-12-10T09:05:00.000Z";
    const later = "2026-12-10T12:00:00.000Z";
    const strange = { message: { model: 7 }, version: "3.0.0" };
    const folder = join(root, "conversation", "subagents");
    await mkdir(folder, { recursive: true });
    await writeFile(file, claudeReplyLine(replyTokens()));
    await writeFile(
      join(folder, "agent-a.jsonl"),
      line({ ...strange, timestamp: later }),
    );
    await writeFile(
      join(folder, "agent-b.jsonl"),
      line({ ...strange, timestamp: earlier }),
    );

    const { unread } = await readAll(claude, { file });

    expect(unread).toMatchObject({
      from: new Date(earlier),
      to: new Date(later),
    });
  });

  async function writeCalls(...lines: string[]): Promise<void> {
    const folder = join(root, "conversation", "subagents", "model-calls");
    await mkdir(folder, { recursive: true });
    await appendFile(join(folder, "calls.jsonl.record"), lines.join(""));
  }

  it("counts what a compaction asked the model, which only the file of calls tells", async () => {
    const reply = replyTokens({ id: "claude:msg_1" });
    await writeFile(
      file,
      [claudeReplyLine(reply), compactedLine("2026-12-24T10:00:00.200Z")].join(
        "",
      ),
    );
    await writeCalls(callLines("req_1", { at: "2026-12-24T10:00:00.000Z" }));

    const { replies, unread, lastToldAt } = await readAll(claude, { file });

    expect(replies).toEqual([
      reply,
      {
        id: "claude:req_1",
        at: new Date("2026-12-24T10:00:00.000Z"),
        model: "claude-haiku-5-5",
        tokens: {
          input: 40,
          cacheRead: 500,
          cacheWriteShort: 7,
          cacheWriteLong: 0,
          output: 30,
        },
        promptTokens: 547,
        webSearches: 0,
        speed: "standard",
        region: "global",
        subagent: null,
        subagentSince: null,
        skill: null,
      },
    ]);
    expect(unread).toBeNull();
    expect(lastToldAt).toEqual(reply.at);
  });

  it("says a compaction whose call no file tells, until its call is read", async () => {
    await writeFile(file, compactedLine("2026-12-24T10:00:00.200Z"));
    await writeCalls(callLines("req_1", { at: "2026-12-24T09:00:00.000Z" }));
    const silent = await readAll(claude, { file });
    await writeCalls(callLines("req_2", { at: "2026-12-24T10:00:00.000Z" }));
    const told = await readAll(claude, { file, cursor: silent.cursor });

    expect(silent.unread).toEqual({
      from: new Date("2026-12-24T09:59:54.200Z"),
      to: new Date("2026-12-24T10:00:00.200Z"),
      agentVersion: "2.1.358",
    });
    expect(told.replies.map(({ id }) => id)).toEqual(["claude:req_2"]);
    expect(told.unread).toBeNull();
  });

  it("knows the call of a compaction it read before the compaction ended, sent and answered in two readings", async () => {
    await writeFile(file, "");
    const [sent, ...rest] = linesOfCall("req_1", {
      at: "2026-12-24T10:00:00.000Z",
    });
    await writeCalls(sent);
    const asked = await readAll(claude, { file });
    await writeCalls(...rest);
    const answered = await readAll(claude, { file, cursor: asked.cursor });
    await appendFile(file, compactedLine("2026-12-24T10:00:00.200Z"));
    const ended = await readAll(claude, { file, cursor: answered.cursor });

    expect(answered.replies).toMatchObject([
      { id: "claude:req_1", model: "claude-haiku-5-5" },
    ]);
    expect(ended).toMatchObject({ replies: [], unread: null });
  });

  async function writeSubagent(id: string, ...lines: string[]): Promise<void> {
    const folder = join(root, "conversation", "subagents");
    await mkdir(folder, { recursive: true });
    await appendFile(join(folder, `agent-${id}.jsonl`), lines.join(""));
  }

  const OPUS_CALL = {
    at: "2026-12-24T10:00:04.900Z",
    model: "claude-opus-5-6",
    agentId: "a1",
  };
  const HAIKU_CALL = {
    at: "2026-12-24T10:00:05.100Z",
    model: "claude-haiku-5-5",
    agentId: "b2",
  };

  it.each([0, 1, 2, 3, 4, 5, 6])(
    "gives each of two compactions made at once its own model and subagent, cut after line %i",
    async (cut) => {
      await writeFile(file, "");
      const [sentOne, askedOne, cameOne] = linesOfCall("req_1", OPUS_CALL);
      const [sentTwo, askedTwo, cameTwo] = linesOfCall("req_2", HAIKU_CALL);
      const lines = [sentOne, askedOne, sentTwo, askedTwo, cameTwo, cameOne];
      await writeCalls(...lines.slice(0, cut));
      const first = await readAll(claude, { file });
      await writeCalls(...lines.slice(cut));
      const second = await readAll(claude, { file, cursor: first.cursor });

      const told = [...first.replies, ...second.replies];
      expect(
        told.map(({ id, model, subagent }) => [id, model, subagent]),
      ).toEqual([
        ["claude:req_2", "claude-haiku-5-5", "b2"],
        ["claude:req_1", "claude-opus-5-6", "a1"],
      ]);
      expect(second.unread).toBeNull();
    },
  );

  it("says since when a subagent works, in a later reading too", async () => {
    const asked = { type: "user", timestamp: "2026-12-24T08:59:00.000Z" };
    const since = new Date(asked.timestamp);
    await writeFile(file, claudeReplyLine(replyTokens()));
    await writeSubagent(
      "a1",
      `${JSON.stringify(asked)}\n${claudeReplyLine(replyTokens({ id: "claude:msg_2" }))}`,
    );
    const first = await readAll(claude, { file });
    await appendFile(
      join(root, "conversation", "subagents", "agent-a1.jsonl"),
      claudeReplyLine(replyTokens({ id: "claude:msg_3" })),
    );
    const second = await readAll(claude, { file, cursor: first.cursor });

    expect(
      [...first.replies, ...second.replies].map(({ id, subagentSince }) => [
        id,
        subagentSince,
      ]),
    ).toEqual([
      ["claude:msg_1", null],
      ["claude:msg_2", since],
      ["claude:msg_3", since],
    ]);
  });

  it("names the subagent of a compaction as its replies do", async () => {
    await writeFile(file, "");
    await writeSubagent(
      "a1",
      claudeReplyLine(replyTokens({ subagent: "general-purpose" })),
    );
    const { cursor } = await readAll(claude, { file });
    await writeCalls(callLines("req_1", OPUS_CALL));

    const { replies } = await readAll(claude, { file, cursor });

    expect(replies).toMatchObject([
      { id: "claude:req_1", subagent: "general-purpose" },
    ]);
  });

  function writeOpusCall(): Promise<void> {
    return writeCalls(callLines("req_1", OPUS_CALL));
  }

  async function writeTwoCompactions(): Promise<void> {
    await writeSubagent(
      "a1",
      compactedLine("2026-12-24T10:00:05.000Z", { agentId: "a1" }),
    );
    await writeSubagent(
      "b2",
      compactedLine("2026-12-24T10:00:05.200Z", { agentId: "b2" }),
    );
  }

  it.each([
    { order: "the compactions first", callsFirst: false },
    { order: "the call first", callsFirst: true },
  ])(
    "says the second of two compactions made at once when only one call is told, $order",
    async ({ callsFirst }) => {
      await writeFile(file, "");
      await (callsFirst ? writeOpusCall() : writeTwoCompactions());
      const first = await readAll(claude, { file });
      await (callsFirst ? writeTwoCompactions() : writeOpusCall());
      const second = await readAll(claude, { file, cursor: first.cursor });

      expect([...first.replies, ...second.replies]).toHaveLength(1);
      expect(second.unread).toEqual({
        from: new Date("2026-12-24T09:59:59.200Z"),
        to: new Date("2026-12-24T10:00:05.200Z"),
        agentVersion: "2.1.358",
      });
    },
  );

  it("lets one call answer one compaction only", async () => {
    await writeFile(
      file,
      [
        compactedLine("2026-12-24T10:00:05.000Z"),
        compactedLine("2026-12-24T10:00:05.200Z"),
      ].join(""),
    );
    await writeCalls(callLines("req_1", { at: "2026-12-24T10:00:04.900Z" }));

    const { replies, unread } = await readAll(claude, { file });

    expect(replies).toHaveLength(1);
    expect(unread).toMatchObject({ to: new Date("2026-12-24T10:00:05.200Z") });
  });

  it("says an answer whose question it cannot find, rather than guess its model", async () => {
    await writeFile(file, "");
    const [, , came] = linesOfCall("req_1", OPUS_CALL);
    await writeCalls(callLines("req_2", HAIKU_CALL), came);

    const { replies, unread } = await readAll(claude, { file });

    expect(replies.map(({ id }) => id)).toEqual(["claude:req_2"]);
    expect(unread).toEqual({
      from: new Date(OPUS_CALL.at),
      to: new Date(OPUS_CALL.at),
      agentVersion: "2.1.358",
    });
  });

  const ONE_LIST = 'Links: [{"title":"SQLite","url":"https://sqlite.org"}]';

  it.each([
    {
      told: "the count Claude Code gives",
      answer: { content: "Web search results", searchCount: 2 },
      searches: 2,
    },
    {
      told: "the lists of links in a subagent, whose file gives no count",
      answer: {
        content: `Web search results for query: "q"\n\n${ONE_LIST}\n\nNo links found.\n\n${ONE_LIST}\n\nLinks: see above`,
      },
      searches: 3,
    },
  ])("counts the web searches from $told", async ({ answer, searches }) => {
    await writeFile(file, searchAskedLine("toolu_1"));
    const asked = await readAll(claude, { file });
    await appendFile(file, searchAnsweredLine("toolu_1", answer));
    const answered = await readAll(claude, { file, cursor: asked.cursor });

    expect(asked.replies).toMatchObject([{ id: "claude:msg_1" }]);
    expect(answered.replies).toEqual([
      {
        id: "claude:toolu_1",
        at: new Date("2026-12-10T09:00:09.000Z"),
        model: "claude-opus-5-6",
        tokens: {
          input: 0,
          cacheRead: 0,
          cacheWriteShort: 0,
          cacheWriteLong: 0,
          output: 0,
        },
        promptTokens: 0,
        webSearches: searches,
        speed: "standard",
        region: null,
        subagent: "general-purpose",
        subagentSince: null,
        skill: null,
      },
    ]);
    expect(answered.unread).toBeNull();
  });

  it.each([
    {
      told: "was refused",
      answer: { content: "The user refused", isError: true },
    },
    {
      told: "failed",
      answer: {
        content: 'Web search results for query: "q"\n\nWeb search error: busy',
      },
    },
  ])("counts nothing for a web search that $told", async ({ answer }) => {
    await writeFile(
      file,
      [searchAskedLine("toolu_1"), searchAnsweredLine("toolu_1", answer)].join(
        "",
      ),
    );

    const { replies, unread } = await readAll(claude, { file });

    expect(replies.map(({ id }) => id)).toEqual(["claude:msg_1"]);
    expect(unread).toBeNull();
  });

  it("says a web search whose result does not tell how many it made", async () => {
    await writeFile(
      file,
      [
        searchAskedLine("toolu_1"),
        searchAnsweredLine("toolu_1", { content: "In a new shape" }),
      ].join(""),
    );

    const { replies, unread } = await readAll(claude, { file });

    expect(replies.map(({ id }) => id)).toEqual(["claude:msg_1"]);
    expect(unread).toMatchObject({
      from: new Date("2026-12-10T09:00:09.000Z"),
      agentVersion: "2.1.358",
    });
  });

  it("says a call made for something it does not know, which a reply may already tell, rather than count it", async () => {
    await writeFile(file, claudeReplyLine(replyTokens()));
    await writeCalls(
      callLines("req_1", { at: "2026-12-24T10:00:00.000Z", source: "other" }),
    );

    const { replies, unread } = await readAll(claude, { file });

    expect(replies).toHaveLength(1);
    expect(unread).toMatchObject({
      from: new Date("2026-12-24T10:00:00.000Z"),
      to: new Date("2026-12-24T10:00:00.000Z"),
    });
  });

  it("starts again from the beginning with a cursor of the version before, which does not know its last reply", async () => {
    await writeFile(
      file,
      ["claude:msg_1", "claude:msg_2"]
        .map((id) => claudeReplyLine(replyTokens({ id })))
        .join(""),
    );
    const first = claudeReplyLine(replyTokens({ id: "claude:msg_1" })).length;
    const cursor = JSON.stringify({
      v: 1,
      value: { offsets: { "conversation.jsonl": first } },
    });

    const { replies } = await readAll(claude, { file, cursor });

    expect(replies.map(({ id }) => id)).toEqual([
      "claude:msg_1",
      "claude:msg_2",
    ]);
  });

  it("starts again from the beginning of a file rewritten shorter, and from a cursor it cannot read", async () => {
    const one = claudeReplyLine(replyTokens({ id: "claude:msg_1" }));
    await writeFile(file, `${one}${one}`);
    const { cursor } = await readAll(claude, { file });
    await writeFile(file, one);

    const shorter = await readAll(claude, { file, cursor });
    const unknown = await readAll(claude, { file, cursor: "no cursor" });
    const newer = await readAll(claude, { file, cursor: '{"v":9,"value":{}}' });

    expect(shorter.replies).toHaveLength(1);
    expect(unknown.replies).toHaveLength(1);
    expect(newer.replies).toHaveLength(1);
  });

  it("finds again the call of each compaction it told, once the conversation or a subagent is rewritten shorter", async () => {
    const [one, two] = ["claude:msg_1", "claude:msg_2"].map((id) =>
      claudeReplyLine(replyTokens({ id })),
    );
    const compacted = compactedLine("2026-12-24T10:00:00.200Z");
    const ofSubagent = compactedLine("2026-12-24T11:00:00.200Z", {
      agentId: "a1",
    });
    const subagent = join(root, "conversation", "subagents", "agent-a1.jsonl");
    await writeCalls(
      callLines("req_1", { at: "2026-12-24T10:00:00.000Z" }),
      callLines("req_2", { at: "2026-12-24T11:00:00.000Z", agentId: "a1" }),
    );
    await writeFile(file, `${one}${compacted}${two}`);
    await writeFile(subagent, `${one}${ofSubagent}`);
    const whole = await readAll(claude, { file });
    await writeFile(file, `${one}${compacted}`);
    const shorter = await readAll(claude, { file, cursor: whole.cursor });
    await writeFile(subagent, ofSubagent);
    const shorterSubagent = await readAll(claude, {
      file,
      cursor: shorter.cursor,
    });

    expect(whole.unread).toBeNull();
    expect(shorter.unread).toBeNull();
    expect(shorterSubagent.unread).toBeNull();
  });

  it("asks no compaction again for a call the file of calls no longer holds", async () => {
    await writeFile(file, compactedLine("2026-12-24T10:00:00.200Z"));
    await writeCalls(
      callLines("req_1", { at: "2026-12-24T10:00:00.000Z" }),
      callLines("req_2", { at: "2026-12-24T11:00:00.000Z" }),
    );
    const { cursor } = await readAll(claude, { file });
    await writeFile(
      join(
        root,
        "conversation",
        "subagents",
        "model-calls",
        "calls.jsonl.record",
      ),
      callLines("req_2", { at: "2026-12-24T11:00:00.000Z" }),
    );

    const { replies, unread } = await readAll(claude, { file, cursor });

    expect(replies.map(({ id }) => id)).toEqual(["claude:req_2"]);
    expect(unread).toBeNull();
  });

  it("still knows the last reply it told and those it could not read, once a shorter file no longer holds them", async () => {
    const last = replyTokens({
      id: "claude:msg_2",
      at: new Date("2026-12-24T10:00:00.000Z"),
    });
    const [early, late] = [
      "2026-12-10T09:10:00.000Z",
      "2026-12-10T09:20:00.000Z",
    ].map((timestamp) => line({ timestamp, message: { id: "msg_x" } }));
    const one = claudeReplyLine(replyTokens({ id: "claude:msg_1" }));
    await writeFile(file, `${one}${early}${late}${claudeReplyLine(last)}`);
    const whole = await readAll(claude, { file });
    await writeFile(file, `${one}${early}`);

    const { unread, lastToldAt } = await readAll(claude, {
      file,
      cursor: whole.cursor,
    });

    expect(whole.unread).toMatchObject({
      from: new Date("2026-12-10T09:10:00.000Z"),
      to: new Date("2026-12-10T09:20:00.000Z"),
    });
    expect(unread).toEqual(whole.unread);
    expect(lastToldAt).toEqual(last.at);
  });

  it("says a file deleted since is gone, or that Claude Code keeps none, and keeps its place in it", async () => {
    await writeFile(file, claudeReplyLine(replyTokens({ id: "claude:msg_1" })));
    const { cursor } = await readAll(claude, { file });
    await rm(file);
    const off = claudeTokenSource({ CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1" });

    const gone = {
      replies: [],
      unread: null,
      lastToldAt: null,
      cursor,
      more: false,
    };
    await expect(readAll(claude, { file, cursor })).resolves.toEqual({
      ...gone,
      missing: "file-gone",
    });
    await expect(readAll(off, { file, cursor })).resolves.toEqual({
      ...gone,
      missing: "history-off",
    });
  });
});
