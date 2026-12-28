import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";

import {
  CODEX_THREAD,
  codexInstructionLine,
  codexLine,
  codexMetaLine,
  codexRecordLine,
  codexRolloutIn,
  codexSettingsLine,
  codexTokenSource,
  writeRollout,
} from "@repo/core/test-utils/codex-rollout-testing";
import { readAll } from "@repo/core/test-utils/cost-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CHILD = "019b4f8e-0000-7000-8000-000000000002";
const OTHER = "019b4f8e-0000-7000-8000-000000000003";
const SESSION = "0c1f5a52-7a8f-4f0e-9d8f-0d7f1f1b2c3d";
const OTHER_SESSION = "1c1f5a52-7a8f-4f0e-9d8f-0d7f1f1b2c3d";
const STARTED = new Date("2026-12-24T09:00:00.000Z");
const FIRST = "2026-12-24T09:00:05.000Z";
const LATER = "2026-12-24T09:01:00.000Z";

function answer(at: string, given: Record<string, unknown> = {}): string {
  return codexLine("response_item", {
    at,
    type: "message",
    role: "assistant",
    content: [],
    ...given,
  });
}

function toolOutput(callId: string | null, type = "function_call_output") {
  return answer(FIRST, { type, call_id: callId, output: "done" });
}

function event(type: string, given: Record<string, unknown> = {}): string {
  return codexLine("event_msg", { at: LATER, type, ...given });
}

function tokenCount(total: number): string {
  return event("token_count", {
    info: {
      total_token_usage: { input_tokens: total, output_tokens: 0 },
      last_token_usage: { input_tokens: 0, output_tokens: 0 },
    },
  });
}

function web(type: string): string {
  return answer(FIRST, { type: "web_search_call", action: { type } });
}

describe("CodexTokenSourceAdapter", () => {
  let home: string;
  let file: string;
  let codex: ReturnType<typeof codexTokenSource>;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "verdikt-codex-tokens-"));
    file = codexRolloutIn(home);
    codex = codexTokenSource();
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  async function idsOf(rollout = file): Promise<string[]> {
    const { replies } = await readAll(codex, { file: rollout });
    return replies.map(({ id }) => id);
  }

  describe("readings", () => {
    it("takes the cache out of the input, never adds the reasoning, and leaves the running totals alone", async () => {
      await writeRollout(file, [codexMetaLine(), codexRecordLine("resp_1")]);

      const { replies, unread } = await readAll(codex, { file });

      expect(unread).toBeNull();
      expect(replies).toMatchObject([
        {
          id: "codex:resp_1",
          tokens: {
            input: 1000,
            cacheRead: 4000,
            cacheWriteShort: 7000,
            cacheWriteLong: 0,
            output: 300,
          },
          promptTokens: 12_000,
          subagent: null,
        },
      ]);
    });

    it("counts a compaction and a resumed turn as the replies they are", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexRecordLine("resp_1"),
        codexRecordLine("resp_compaction"),
        codexLine("compacted", {
          message: "",
          latest_token_usage_record: { response_id: "resp_compaction" },
        }),
        codexRecordLine("resp_2", { turn_id: "resumed" }),
      ]);

      await expect(idsOf()).resolves.toEqual([
        "codex:resp_1",
        "codex:resp_compaction",
        "codex:resp_2",
      ]);
    });

    it("takes the model of the turn when a record of an older Codex names none", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexLine("turn_context", { model: "gpt-6.1-sol" }),
        codexRecordLine("resp_1", { model: undefined }),
        codexLine("turn_context", { model: "gpt-6-luna" }),
        codexRecordLine("resp_2", { model: undefined }),
      ]);

      const { replies } = await readAll(codex, { file });

      expect(replies.map(({ model }) => model)).toEqual([
        "gpt-6.1-sol",
        "gpt-6-luna",
      ]);
    });

    it("says a record whose model nothing tells could not be read", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexRecordLine("resp_1", { model: undefined, at: FIRST }),
      ]);

      await expect(readAll(codex, { file })).resolves.toMatchObject({
        replies: [],
        unread: { from: new Date(FIRST), agentVersion: "0.180.0" },
      });
    });

    it("reads the speed in force at each reply, a later reading included", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexSettingsLine({ service_tier: "priority" }),
        codexRecordLine("resp_1"),
        codexSettingsLine({ service_tier: "flex" }),
      ]);
      const first = await readAll(codex, { file });
      await appendFile(file, codexRecordLine("resp_2"));
      await appendFile(file, codexSettingsLine({ service_tier: "default" }));
      await appendFile(file, codexRecordLine("resp_3"));

      const second = await readAll(codex, { file, cursor: first.cursor });

      expect(
        [...first.replies, ...second.replies].map(({ speed }) => speed),
      ).toEqual(["fast", "flex", "standard"]);
    });

    it("does not know the speed until settings of the conversation tell it, those copied from another left out", async () => {
      await writeRollout(file, [
        codexMetaLine({ forked_from_id: OTHER }),
        codexSettingsLine({ service_tier: "priority" }, null),
        codexSettingsLine({ service_tier: "priority" }, OTHER),
        codexLine("turn_context", { model: "gpt-6.2-sol" }),
        codexRecordLine("resp_1"),
        codexSettingsLine({}),
        codexRecordLine("resp_2"),
      ]);

      const { replies } = await readAll(codex, { file });

      expect(replies.map(({ speed }) => speed)).toEqual([
        "unknown",
        "standard",
      ]);
    });

    it.each([
      { said: "default", after: 2000, meta: {}, speed: "standard" },
      { said: "priority", after: 2000, meta: {}, speed: "fast" },
      { said: "default", after: 31_000, meta: {}, speed: "unknown" },
      { said: "default", after: -1000, meta: {}, speed: "unknown" },
      {
        said: "default",
        after: 2000,
        meta: { forked_from_id: OTHER },
        speed: "unknown",
      },
    ])(
      "takes the speed Verdikt started a first turn with, $said, told $after ms before a conversation with $meta: $speed",
      async ({ said, after, meta, speed }) => {
        const startedAt = new Date("2026-12-20T10:00:00.000Z");
        const from = new Date(startedAt.getTime() - after).toISOString();
        await writeRollout(file, [
          codexMetaLine({ timestamp: startedAt.toISOString(), ...meta }),
          codexInstructionLine(SESSION, `Verdikt speed: ${said} from ${from}`),
          codexLine("turn_context", { model: "gpt-6.2-sol" }),
          codexRecordLine("resp_1"),
          codexSettingsLine({ service_tier: "flex" }),
          codexRecordLine("resp_2"),
        ]);

        const { replies } = await readAll(codex, { file });

        expect(replies.map((reply) => reply.speed)).toEqual([speed, "flex"]);
      },
    );

    it("counts the searches of a reply, not the pages it opened", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        web("search"),
        web("open_page"),
        codexRecordLine("resp_1"),
        codexRecordLine("resp_2"),
      ]);

      const { replies } = await readAll(codex, { file });

      expect(replies.map(({ webSearches }) => webSearches)).toEqual([1, 0]);
    });

    it("reads the subagents, theirs included, without what they copied from their parent", async () => {
      await writeRollout(file, [codexMetaLine(), codexRecordLine("resp_1")]);
      await writeRollout(
        codexRolloutIn(home, { thread: CHILD, day: "2026-12-25" }),
        [
          codexMetaLine({
            id: CHILD,
            parent_thread_id: CODEX_THREAD,
            forked_from_id: CODEX_THREAD,
            agent_role: "explorer",
          }),
          answer(FIRST),
          codexSettingsLine({ service_tier: "priority" }),
          codexRecordLine("resp_1"),
          codexSettingsLine({}, CHILD),
          codexRecordLine("resp_2", { thread_id: CHILD }),
        ],
      );
      await writeRollout(codexRolloutIn(home, { thread: OTHER }), [
        codexMetaLine({ id: OTHER, parent_thread_id: CHILD }),
        codexRecordLine("resp_3", { thread_id: OTHER }),
      ]);

      const { replies, unread } = await readAll(codex, { file });

      expect(unread).toBeNull();
      expect(
        replies.map(({ id, subagent, speed }) => [id, subagent, speed]),
      ).toEqual([
        ["codex:resp_1", null, "unknown"],
        ["codex:resp_3", OTHER, "unknown"],
        ["codex:resp_2", "explorer", "standard"],
      ]);
    });

    it("leaves the other conversations of the day, a fork of this one included", async () => {
      await writeRollout(file, [codexMetaLine(), codexRecordLine("resp_1")]);
      await writeRollout(codexRolloutIn(home, { thread: OTHER }), [
        codexMetaLine({
          id: OTHER,
          session_id: OTHER,
          forked_from_id: CODEX_THREAD,
        }),
        codexRecordLine("resp_2", { thread_id: OTHER }),
      ]);

      await expect(idsOf()).resolves.toEqual(["codex:resp_1"]);
    });

    it("counts the reviews of a guardian its parent tells", async () => {
      const review = (given: Record<string, unknown>) =>
        codexLine("event_msg", {
          at: FIRST,
          type: "raw_response_completed",
          response_id: "resp_1",
          guardian: { parent_turn_id: "turn", model: "codex-auto-review" },
          ...given,
        });
      await writeRollout(file, [
        codexMetaLine(),
        review({
          token_usage: {
            input_tokens: 100,
            cached_input_tokens: 0,
            output_tokens: 5,
          },
        }),
        review({ token_usage: "much" }),
      ]);

      await expect(readAll(codex, { file })).resolves.toMatchObject({
        replies: [
          {
            id: "codex:resp_1",
            model: "codex-auto-review",
            subagent: "guardian",
          },
        ],
        unread: { from: new Date(FIRST), to: new Date(FIRST) },
      });
    });

    it("reads a file Codex compressed since, from where it stopped", async () => {
      const lines = [codexMetaLine(), codexRecordLine("resp_1")];
      await writeRollout(file, lines);
      const { cursor } = await readAll(codex, { file });
      await rm(file);
      await writeFile(
        `${file}.zst`,
        zstdCompressSync([...lines, codexRecordLine("resp_2")].join("")),
      );

      const { replies } = await readAll(codex, { file, cursor });

      expect(replies.map(({ id }) => id)).toEqual(["codex:resp_2"]);
      await expect(idsOf()).resolves.toEqual(["codex:resp_1", "codex:resp_2"]);
    });

    it("fails on a compressed file cut short, and never takes it for whole", async () => {
      await writeRollout(file, []);
      await rm(file);
      const whole = zstdCompressSync(
        Array.from({ length: 50 }, (_, index) =>
          codexRecordLine(`resp_${String(index)}`),
        ).join(""),
      );
      await writeFile(`${file}.zst`, whole.subarray(0, whole.length - 20));

      await expect(readAll(codex, { file })).rejects.toThrow(
        "unexpected end of file",
      );
    });

    it("waits for the end of a line still being written", async () => {
      const second = codexRecordLine("resp_2");
      await writeRollout(file, [
        codexMetaLine(),
        codexRecordLine("resp_1"),
        second.slice(0, 60),
      ]);
      const half = await readAll(codex, { file });
      await appendFile(file, second.slice(60));
      const whole = await readAll(codex, { file, cursor: half.cursor });

      expect(half.replies.map(({ id }) => id)).toEqual(["codex:resp_1"]);
      expect(whole.replies.map(({ id }) => id)).toEqual(["codex:resp_2"]);
    });

    it("says the answers no record counts, such as those of a Codex that wrote none", async () => {
      await writeRollout(file, [
        codexMetaLine({ cli_version: "0.140.0" }),
        answer(FIRST, { type: "reasoning" }),
        codexLine("event_msg", { type: "token_count", info: null }),
        answer(LATER),
      ]);

      await expect(readAll(codex, { file })).resolves.toMatchObject({
        replies: [],
        unread: {
          from: new Date(FIRST),
          to: new Date(LATER),
          agentVersion: "0.140.0",
        },
      });
    });

    it("says the reply cut before its record beside those it counts, until its record comes", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        answer(FIRST),
        codexRecordLine("resp_1", { at: FIRST }),
        answer(LATER, { type: "function_call" }),
      ]);
      const cut = await readAll(codex, { file });
      await appendFile(file, codexRecordLine("resp_2", { at: LATER }));
      const whole = await readAll(codex, { file, cursor: cut.cursor });

      expect(cut).toMatchObject({
        replies: [{ id: "codex:resp_1" }],
        unread: { from: new Date(LATER), to: new Date(LATER) },
        lastToldAt: new Date(FIRST),
      });
      expect(whole).toMatchObject({
        replies: [{ id: "codex:resp_2" }],
        unread: null,
        lastToldAt: new Date(LATER),
      });
    });

    it.each([
      ["the output of its tool", toolOutput("call_1")],
      [
        "the output of its custom tool",
        toolOutput("call_1", "custom_tool_call_output"),
      ],
      ["a stopped turn", event("turn_aborted")],
      ["a finished turn", event("task_complete")],
      ["a new turn", codexLine("turn_context", { model: "gpt-6.2-sol" })],
    ])(
      "keeps saying an answer %s left without a record, once a later one has its own",
      async (_, line) => {
        await writeRollout(file, [
          codexMetaLine(),
          web("search"),
          line,
          answer(LATER, { type: "function_call" }),
          codexRecordLine("resp_2", { at: LATER }),
        ]);

        const first = await readAll(codex, { file });
        const second = await readAll(codex, { file, cursor: first.cursor });

        expect(first).toMatchObject({
          replies: [{ id: "codex:resp_2", webSearches: 0 }],
          unread: { from: new Date(FIRST), to: new Date(FIRST) },
        });
        expect(second.unread).toEqual(first.unread);
      },
    );

    it.each([[""], [null]])(
      "waits for the record after an output that answers no call, its id being %j",
      async (callId) => {
        await writeRollout(file, [
          codexMetaLine(),
          answer(FIRST, { type: "function_call" }),
          toolOutput(callId),
          codexRecordLine("resp_1"),
          toolOutput("call_1"),
          event("task_complete"),
        ]);

        await expect(readAll(codex, { file })).resolves.toMatchObject({
          replies: [{ id: "codex:resp_1" }],
          unread: null,
        });
      },
    );

    it.each([
      event("exited_review_mode"),
      event("item_completed", { item: { type: "ExitedReviewMode" } }),
    ])(
      "never takes the message Codex writes after a review for an answer",
      async (exited) => {
        await writeRollout(file, [
          codexMetaLine(),
          exited,
          answer(FIRST),
          event("task_complete", { last_agent_message: null }),
        ]);

        await expect(readAll(codex, { file })).resolves.toMatchObject({
          replies: [],
          unread: null,
        });
      },
    );

    it.each([
      ["tokens used", tokenCount(100)],
      [
        "a turn that ended with an answer",
        event("task_complete", { last_agent_message: "Done." }),
      ],
    ])(
      "says it understood nothing in a file that tells of %s",
      async (_, line) => {
        await writeRollout(file, [
          codexMetaLine(),
          codexLine("model_answer", { text: "Done." }),
          codexLine("model_usage", { input: 100 }),
          line,
        ]);

        await expect(readAll(codex, { file })).resolves.toMatchObject({
          replies: [],
          unread: {
            from: new Date(LATER),
            to: new Date(LATER),
            agentVersion: "0.180.0",
          },
        });
      },
    );

    it("says nothing is missing in a session stopped before any answer", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexLine("turn_context", { model: "gpt-6.2-sol" }),
        event("token_count", { info: null }),
        tokenCount(0),
        event("turn_aborted"),
        event("task_complete", { last_agent_message: null }),
      ]);

      await expect(readAll(codex, { file })).resolves.toMatchObject({
        replies: [],
        unread: null,
      });
    });

    it("says the tokens used without a record since those it counted, not a total told twice", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        tokenCount(0),
        codexRecordLine("resp_1"),
        tokenCount(0),
        tokenCount(100),
        tokenCount(100),
      ]);
      const counted = await readAll(codex, { file });
      await appendFile(file, tokenCount(150));
      const more = await readAll(codex, { file, cursor: counted.cursor });

      expect(counted.unread).toBeNull();
      expect(more.unread).toMatchObject({ from: new Date(LATER) });
    });

    it("never takes the total a fork starts from for tokens of its own", async () => {
      await writeRollout(file, [
        codexMetaLine({ forked_from_id: OTHER }),
        codexSettingsLine({}),
        tokenCount(100),
      ]);

      await expect(readAll(codex, { file })).resolves.toMatchObject({
        unread: null,
      });
    });

    it("says a record it cannot read beside others, a later reading included", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexRecordLine("resp_1"),
        codexRecordLine("resp_2", { at: LATER, usage: { input_tokens: -1 } }),
      ]);

      const first = await readAll(codex, { file });
      const second = await readAll(codex, { file, cursor: first.cursor });

      expect(first.replies.map(({ id }) => id)).toEqual(["codex:resp_1"]);
      expect(first.unread).toEqual({
        from: new Date(LATER),
        to: new Date(LATER),
        agentVersion: "0.180.0",
      });
      expect(second).toMatchObject({ replies: [], unread: first.unread });
    });

    it("reads again from the start with a cursor it cannot read", async () => {
      await writeRollout(file, [codexMetaLine(), codexRecordLine("resp_1")]);

      const { replies } = await readAll(codex, { file, cursor: "not json" });

      expect(replies).toHaveLength(1);
    });
  });

  describe("conversationFilesOf", () => {
    const asked = [
      { sessionId: SESSION, startedAt: STARTED },
      { sessionId: OTHER_SESSION, startedAt: STARTED },
    ];

    it("tells apart two sessions started together in one folder by the mark each was given", async () => {
      const other = codexRolloutIn(home, { thread: OTHER });
      await writeRollout(file, [
        codexMetaLine(),
        codexInstructionLine(SESSION),
      ]);
      await writeRollout(other, [
        codexMetaLine({ id: OTHER, session_id: OTHER }),
        codexInstructionLine(OTHER_SESSION),
      ]);

      await expect(
        codex.conversationFilesOf(asked, [join(home, "sessions")]),
      ).resolves.toEqual(
        new Map([
          [SESSION, file],
          [OTHER_SESSION, other],
        ]),
      );
    });

    it("finds the file whatever the day of its folder in the time zone, compressed or not", async () => {
      const eve = codexRolloutIn(home, { day: "2026-12-23" });
      await writeRollout(eve, []);
      await rm(eve);
      await writeFile(
        `${eve}.zst`,
        zstdCompressSync(codexMetaLine() + codexInstructionLine(SESSION)),
      );

      await expect(
        codex.conversationFilesOf(asked, [join(home, "sessions")]),
      ).resolves.toEqual(new Map([[SESSION, eve]]));
    });

    it("never takes a subagent, a fork or a session with no mark for the session's own", async () => {
      await writeRollout(file, [codexMetaLine(), codexRecordLine("resp_1")]);
      await writeRollout(codexRolloutIn(home, { thread: CHILD }), [
        codexMetaLine({ id: CHILD, parent_thread_id: CODEX_THREAD }),
        codexInstructionLine(SESSION),
      ]);
      await writeRollout(codexRolloutIn(home, { thread: OTHER }), [
        codexMetaLine({ id: OTHER, forked_from_id: CODEX_THREAD }),
        codexInstructionLine(SESSION),
      ]);

      await expect(
        codex.conversationFilesOf(asked, [join(home, "sessions")]),
      ).resolves.toEqual(new Map());
    });

    it("never chooses between two files with the same mark", async () => {
      await writeRollout(file, [
        codexMetaLine(),
        codexInstructionLine(SESSION),
      ]);
      await writeRollout(codexRolloutIn(home, { thread: OTHER }), [
        codexMetaLine({ id: OTHER, session_id: OTHER }),
        codexInstructionLine(SESSION),
      ]);

      await expect(
        codex.conversationFilesOf(asked, [join(home, "sessions")]),
      ).resolves.toEqual(new Map());
    });

    it("looks in the folder of every account", async () => {
      const own = codexRolloutIn(join(home, "own"));
      const work = codexRolloutIn(join(home, "work"), { thread: OTHER });
      await writeRollout(own, [codexMetaLine(), codexInstructionLine(SESSION)]);
      await writeRollout(work, [
        codexMetaLine(),
        codexInstructionLine(OTHER_SESSION),
      ]);

      await expect(
        codex.conversationFilesOf(asked, [
          join(home, "own", "sessions"),
          join(home, "work", "sessions"),
        ]),
      ).resolves.toEqual(
        new Map([
          [SESSION, own],
          [OTHER_SESSION, work],
        ]),
      );
    });
  });
});
