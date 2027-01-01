import { once } from "node:events";
import { request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import type {
  FrictionArrival,
  HookReport,
  OutputVerdict,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { COMMAND_BODY_LIMIT_BYTES } from "@repo/core/modules/session/adapters/hook-receiver/node-http-command-exchange.client";
import {
  FRICTION_BODY_LIMIT_BYTES,
  HOOK_BODY_LIMIT_BYTES,
  NodeHttpHookReceiverAdapter,
  OUTPUT_BODY_LIMIT_BYTES,
} from "@repo/core/modules/session/adapters/hook-receiver/node-http-hook-receiver.adapter";
import {
  TOOL_BODY_LIMIT_BYTES,
  TOOLS_CLOSED_HERE,
} from "@repo/core/modules/session/adapters/hook-receiver/tool-request.mapper";
import { FRICTION_SENTENCE_LONGEST } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "a-token-of-the-start";

interface Answer {
  status: number;
  body: string;
}

interface Post {
  path?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
}

describe("NodeHttpHookReceiverAdapter, on a real loopback", () => {
  let receiver: NodeHttpHookReceiverAdapter;
  let url: URL;
  let reports: HookReport[];
  let frictions: FrictionArrival[];

  async function listen(
    maxBodyBytes?: number,
    stillThereMs?: number,
  ): Promise<void> {
    receiver = new NodeHttpHookReceiverAdapter({
      ...(maxBodyBytes === undefined ? {} : { maxBodyBytes }),
      ...(stillThereMs === undefined ? {} : { stillThereMs }),
    });
    reports = [];
    frictions = [];
    url = new URL(
      await receiver.listen({
        commandOf: () => null,
        onReport: (report) => {
          reports.push(report);
        },
        onDiagnostics: () => Promise.resolve("all is well"),
        onLabel: () => Promise.resolve(null),
        onFlowCheck: () => Promise.resolve(null),
        onTool: async (_token, { words }) => {
          if (words[0] === "slow") await sleep(50);
          if (words.includes("break")) throw new Error("broken");
          return { code: 0, out: words.join(" "), err: "" };
        },
        onOutput: ({ text }) =>
          Promise.resolve(
            text.startsWith("branch=")
              ? {
                  accepted: false,
                  refusal:
                    'This step declares no output "branch": it declares pr_url.',
                  reason: "undeclared",
                }
              : { accepted: true, refusal: null },
          ),
        onFriction: (arrival) => {
          frictions.push(arrival);
          if (arrival.text === "flood") {
            return {
              accepted: false,
              refusal: "Report this one later.",
              reason: "too-many",
            };
          }
          return arrival.text === ""
            ? {
                accepted: false,
                refusal: "Write the friction in one sentence.",
                reason: "invalid",
              }
            : { accepted: true, refusal: null };
        },
      }),
    );
    receiver.admit(TOKEN);
  }

  function tool(
    body: string,
    headers: Record<string, string> = {},
  ): Promise<Answer> {
    return post({ path: "/tool", body, headers });
  }

  function postAnswer(token: string, body: string): Promise<Answer> {
    return post({
      path: "/answer",
      body,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
    });
  }

  function post(input: Post = {}): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const sent = request(
        {
          host: url.hostname,
          port: url.port,
          path: input.path ?? "/hook/Stop",
          method: input.method ?? "POST",
          headers: {
            host: url.host,
            "content-type": "application/json",
            authorization: `Bearer ${TOKEN}`,
            ...input.headers,
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("error", reject);
          response.on("end", () => {
            resolve({
              status: response.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          });
        },
      );
      sent.on("error", reject);
      sent.end(input.body ?? '{"session_id":"s"}');
    });
  }

  function postCommand(token: string, body = "{}"): Promise<Answer> {
    return post({
      path: "/command",
      body,
      headers: { authorization: `Bearer ${token}` },
    });
  }

  beforeEach(async () => {
    await listen();
  });

  afterEach(async () => {
    await receiver.close();
  });

  it("answers an empty 200 and delivers the event named by the path", async () => {
    await expect(post({ path: "/hook/PreToolUse" })).resolves.toEqual({
      status: 200,
      body: "",
    });

    await vi.waitFor(() => {
      expect(reports).toEqual([
        {
          token: TOKEN,
          n: 1,
          event: "PreToolUse",
          body: { session_id: "s" },
          bytes: 18,
        },
      ]);
    });
  });

  it.each([
    {
      refused: "a method other than POST",
      input: { method: "PUT" },
      status: 405,
    },
    {
      refused: "a path other than /hook/<Event>",
      input: { path: "/hooks/Stop" },
      status: 404,
    },
    {
      refused: "an event that is not a word",
      input: { path: "/hook/Stop/../x" },
      status: 404,
    },
    {
      refused: "a body that is not JSON",
      input: { headers: { "content-type": "text/plain" } },
      status: 415,
    },
    {
      refused: "another Host",
      input: { headers: { host: "localhost:1" } },
      status: 403,
    },
    {
      refused: "an Origin, as a browser sends",
      input: { headers: { origin: "https://evil.example" } },
      status: 403,
    },
    {
      refused: "no token",
      input: { headers: { authorization: "" } },
      status: 403,
    },
    {
      refused: "a token it does not know",
      input: { headers: { authorization: "Bearer guessed" } },
      status: 403,
    },
  ])(
    "refuses $refused without a word, and delivers nothing",
    async ({ input, status }) => {
      await expect(post(input)).resolves.toEqual({ status, body: "" });

      expect(reports).toEqual([]);
    },
  );

  it("accepts a JSON content type with its charset", async () => {
    await post({
      headers: { "content-type": "application/json; charset=utf-8" },
    });

    await vi.waitFor(() => {
      expect(reports).toHaveLength(1);
    });
  });

  it("refuses a token once it is revoked", async () => {
    receiver.revoke(TOKEN);

    await expect(post()).resolves.toMatchObject({ status: 403 });
  });

  it("reads a body of 8 MiB whole", async () => {
    const text = "x".repeat(8 * 1024 * 1024);
    const body = JSON.stringify({ tool_response: text });

    await expect(post({ body })).resolves.toEqual({ status: 200, body: "" });

    await vi.waitFor(() => {
      expect(reports).toHaveLength(1);
    });
    expect(reports[0]?.bytes).toBe(Buffer.byteLength(body));
    expect(reports[0]?.body).toEqual({ tool_response: text });
  });

  it("caps a body at 32 MiB by default", () => {
    expect(HOOK_BODY_LIMIT_BYTES).toBe(32 * 1024 * 1024);
  });

  it("still delivers the event of a body past its cap, without the body", async () => {
    await receiver.close();
    await listen(64);
    const body = JSON.stringify({ tool_response: "y".repeat(100) });

    await expect(post({ body })).resolves.toEqual({ status: 200, body: "" });

    await vi.waitFor(() => {
      expect(reports).toEqual([
        {
          token: TOKEN,
          n: 1,
          event: "Stop",
          body: null,
          bytes: Buffer.byteLength(body),
        },
      ]);
    });
  });

  it("delivers the event of a body that is not readable JSON, without the body", async () => {
    await post({ body: '{"session_id": ' });

    await vi.waitFor(() => {
      expect(reports).toMatchObject([{ event: "Stop", body: null }]);
    });
  });

  it("numbers the reports as they arrive, not as their bodies end", async () => {
    const slow = request({
      host: url.hostname,
      port: url.port,
      path: "/hook/PreToolUse",
      method: "POST",
      headers: {
        host: url.host,
        "content-type": "application/json",
        expect: "100-continue",
        authorization: `Bearer ${TOKEN}`,
      },
    });
    const slowAnswered = new Promise<void>((resolve) => {
      slow.on("response", (response) => {
        response.resume();
        response.on("end", resolve);
      });
    });
    const numbered = once(slow, "continue");
    slow.write('{"tool_input":');
    await numbered;

    await post({ path: "/hook/PostToolUse" });
    await vi.waitFor(() => {
      expect(reports.map(({ event, n }) => [event, n])).toEqual([
        ["PostToolUse", 2],
      ]);
    });
    slow.end('"ls"}');
    await slowAnswered;

    await vi.waitFor(() => {
      expect(reports.map(({ event, n }) => [event, n])).toEqual([
        ["PostToolUse", 2],
        ["PreToolUse", 1],
      ]);
    });
  });

  it("listens no more once closed, and listens again when asked", async () => {
    await receiver.close();

    await expect(post()).rejects.toThrow(/ECONNREFUSED/u);
    const again = await receiver.listen({
      commandOf: () => null,
      onReport: () => undefined,
      onFriction: () => ({ accepted: true, refusal: null }),
      onDiagnostics: () => Promise.resolve(null),
      onOutput: () => Promise.resolve(null),
      onLabel: () => Promise.resolve(null),
      onFlowCheck: () => Promise.resolve(null),
      onTool: () => Promise.resolve(null),
    });
    expect(again).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
  });

  function postFriction(input: Post = {}): Promise<Answer> {
    return post({
      path: "/friction",
      body: "the test helper hides its fixtures",
      ...input,
      headers: { "content-type": "text/plain", ...input.headers },
    });
  }

  describe("a friction", () => {
    it("answers 204 and hands over the sentence of an admitted token, without numbering it as a hook report", async () => {
      await expect(postFriction()).resolves.toEqual({ status: 204, body: "" });

      expect(frictions).toEqual([
        { token: TOKEN, text: "the test helper hides its fixtures" },
      ]);
      expect(reports).toEqual([]);
    });

    it("reads the sentence as UTF-8 with a charset given", async () => {
      await postFriction({
        body: "le lint refuse « ça »",
        headers: { "content-type": "text/plain; charset=utf-8" },
      });

      expect(frictions).toEqual([
        { token: TOKEN, text: "le lint refuse « ça »" },
      ]);
    });

    it("answers 400 with the refusal the session hooks give, for the command to show", async () => {
      await expect(postFriction({ body: "" })).resolves.toEqual({
        status: 400,
        body: "Write the friction in one sentence.",
      });
    });

    it("answers 429 with the refusal of a session that reported too many frictions", async () => {
      await expect(postFriction({ body: "flood" })).resolves.toEqual({
        status: 429,
        body: "Report this one later.",
      });
    });

    it("takes the longest sentence in any characters, and refuses a larger body with 413", async () => {
      await expect(
        postFriction({ body: "€".repeat(FRICTION_SENTENCE_LONGEST) }),
      ).resolves.toMatchObject({ status: 204 });
      const largest = "x".repeat(FRICTION_BODY_LIMIT_BYTES);

      await expect(postFriction({ body: largest })).resolves.toMatchObject({
        status: 204,
      });
      await expect(postFriction({ body: `${largest}x` })).resolves.toEqual({
        status: 413,
        body: "",
      });
      expect(frictions).toHaveLength(2);
    });

    it.each([
      {
        refused: "a method other than POST",
        input: { method: "PUT" },
        status: 405,
      },
      {
        refused: "a body that is not plain text",
        input: { headers: { "content-type": "application/json" } },
        status: 415,
      },
      {
        refused: "another Host",
        input: { headers: { host: "localhost:1" } },
        status: 403,
      },
      {
        refused: "an Origin, as a browser sends",
        input: { headers: { origin: "https://evil.example" } },
        status: 403,
      },
      {
        refused: "no token",
        input: { headers: { authorization: "" } },
        status: 403,
      },
      {
        refused: "a token it does not know",
        input: { headers: { authorization: "Bearer guessed" } },
        status: 403,
      },
    ])(
      "refuses $refused without a word, and hands over nothing",
      async ({ input, status }) => {
        await expect(postFriction(input)).resolves.toEqual({
          status,
          body: "",
        });

        expect(frictions).toEqual([]);
      },
    );
  });

  describe("a command", () => {
    const STEP = "a-token-of-a-script-step";
    const NOTIFY = "a-token-of-a-notify-script-with-no-door";

    beforeEach(() => {
      const channel = {
        onLabel: null,
        onOutput: () => ({ accepted: true, refusal: null }) as const,
        onAnswer: null,
        onTool: null,
      };
      receiver.admitChannel(NOTIFY, { ...channel, onCommand: null });
      receiver.admitChannel(STEP, {
        ...channel,
        onCommand: ({ text, write }) => {
          write(`{"heard":${text}}`);
          write('{"kind":"exit","code":0}');
          return Promise.resolve();
        },
      });
    });

    it("streams one line per frame to the step that runs it", async () => {
      await expect(postCommand(STEP, "[1]")).resolves.toEqual({
        status: 200,
        body: '{"heard":[1]}\n{"kind":"exit","code":0}\n',
      });
    });

    it("refuses a notify script, an unknown token and a page", async () => {
      await expect(postCommand(NOTIFY)).resolves.toMatchObject({ status: 403 });
      await expect(postCommand("unknown")).resolves.toMatchObject({
        status: 403,
      });
      await expect(
        post({
          path: "/command",
          headers: {
            authorization: `Bearer ${STEP}`,
            origin: "https://example.com",
          },
        }),
      ).resolves.toMatchObject({ status: 403 });
    });

    it("refuses a request over its size limit", async () => {
      await expect(
        postCommand(STEP, "x".repeat(COMMAND_BODY_LIMIT_BYTES + 1)),
      ).resolves.toMatchObject({ status: 413 });
    });
  });

  describe("a tool command", () => {
    it("answers 200 with the reply as JSON, numbering no hook report", async () => {
      await expect(tool('["list","videos"]')).resolves.toEqual({
        status: 200,
        body: '{"code":0,"out":"list videos","err":""}',
      });
      expect(reports).toEqual([]);
    });

    it("answers 400 to anything but a list of words, 413 past its size, and 500 when it breaks", async () => {
      for (const body of ["{", '{"words":[]}', "[1]", '"list"']) {
        expect((await tool(body)).status).toBe(400);
      }
      const long = JSON.stringify(["x".repeat(TOOL_BODY_LIMIT_BYTES)]);
      expect((await tool(long)).status).toBe(413);
      expect((await tool('["break"]')).status).toBe(500);
    });

    it("says it is still there while a tool takes long, so that no HTTP limit cuts it", async () => {
      await receiver.close();
      await listen(undefined, 5);

      const { status, body } = await tool('["slow"]');
      expect(status).toBe(200);
      expect(body).toMatch(/^ {2,}\{/u);
      expect(JSON.parse(body)).toEqual({ code: 0, out: "slow", err: "" });
      await expect(tool('["slow","break"]')).rejects.toThrow(
        /aborted|hang up|reset/u,
      );
    });

    it("refuses a page, a form and a wrong token", async () => {
      const refused = await Promise.all([
        tool("[]", { origin: "https://example.test" }),
        tool("[]", { "content-type": "text/plain" }),
        tool("[]", { authorization: "Bearer another" }),
      ]);
      expect(refused.map(({ status }) => status)).toEqual([403, 415, 403]);
    });

    it("says to a script that takes no tool that it cannot run one", async () => {
      receiver.admitChannel("a-notify-script", {
        onOutput: () => ({ accepted: true, refusal: null }),
        onAnswer: null,
        onCommand: null,
        onLabel: null,
        onTool: null,
      });
      await expect(
        tool("[]", { authorization: "Bearer a-notify-script" }),
      ).resolves.toEqual({ status: 403, body: TOOLS_CLOSED_HERE });
    });
  });

  describe("an answer", () => {
    const RELAY = "a-token-of-a-notify-script";
    const QUIET = "a-token-of-a-script-step-with-no-ask";
    let answers: string[];

    beforeEach(() => {
      answers = [];
      receiver.admitChannel(RELAY, {
        onCommand: null,
        onLabel: null,
        onOutput: () => ({ accepted: true, refusal: null }),
        onAnswer: (text) => {
          answers.push(text);
          return Promise.resolve(
            text.includes("late")
              ? {
                  accepted: false,
                  refusal: "This ask is already answered.",
                  reason: "closed",
                }
              : { accepted: true, refusal: null },
          );
        },
        onTool: null,
      });
      receiver.admitChannel(QUIET, {
        onCommand: null,
        onLabel: null,
        onOutput: () => ({ accepted: true, refusal: null }),
        onAnswer: null,
        onTool: null,
      });
    });

    it("answers 204 once the ask takes it, and 409 with the refusal once it is closed", async () => {
      await expect(postAnswer(RELAY, '{"choice":"careful"}')).resolves.toEqual({
        status: 204,
        body: "",
      });
      await expect(postAnswer(RELAY, '{"choice":"late"}')).resolves.toEqual({
        status: 409,
        body: "This ask is already answered.",
      });
      expect(answers).toEqual(['{"choice":"careful"}', '{"choice":"late"}']);
    });

    it("refuses an answer from a channel that relays no ask", async () => {
      await expect(postAnswer(QUIET, '{"choice":"careful"}')).resolves.toEqual({
        status: 403,
        body: "",
      });
    });
  });

  describe("an output", () => {
    const CHANNEL = "a-token-of-a-script-step";
    let outputs: string[];
    let verdict: OutputVerdict;

    function postOutput(input: Post = {}): Promise<Answer> {
      return post({
        path: "/output",
        body: "pr_url=https://example.test/pr/1",
        ...input,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${CHANNEL}`,
          ...input.headers,
        },
      });
    }

    beforeEach(() => {
      outputs = [];
      verdict = { accepted: true, refusal: null };
      receiver.admitChannel(CHANNEL, {
        onCommand: null,
        onLabel: null,
        onOutput: (text) => {
          outputs.push(text);
          return verdict;
        },
        onAnswer: null,
        onTool: null,
      });
    });

    it("answers 204 and hands over the output, numbering no hook report", async () => {
      await expect(postOutput()).resolves.toEqual({ status: 204, body: "" });

      expect(outputs).toEqual(["pr_url=https://example.test/pr/1"]);
      expect(reports).toEqual([]);
    });

    it.each([
      { reason: "invalid", status: 400 },
      { reason: "too-large", status: 413 },
      { reason: "too-many", status: 429 },
    ] as const)(
      "answers $status, saying why, an output the channel refuses as $reason",
      async ({ reason, status }) => {
        verdict = { accepted: false, refusal: "Refused.", reason };

        await expect(postOutput()).resolves.toEqual({
          status,
          body: "Refused.",
        });
      },
    );

    it("answers the output of a session token as its handler decided, 422 for an undeclared key", async () => {
      receiver.admit("a-session-token");
      const session = { authorization: "Bearer a-session-token" };

      await expect(
        postOutput({ headers: session, body: "pr_url=x" }),
      ).resolves.toEqual({ status: 204, body: "" });
      await expect(
        postOutput({ headers: session, body: "branch=main" }),
      ).resolves.toEqual({
        status: 422,
        body: 'This step declares no output "branch": it declares pr_url.',
      });
      expect(outputs).toEqual([]);
    });

    it("refuses a body past the longest key and value with 413, saying the limit", async () => {
      await expect(
        postOutput({ body: `k=${"x".repeat(OUTPUT_BODY_LIMIT_BYTES)}` }),
      ).resolves.toEqual({
        status: 413,
        body: "An output value holds 64 KiB at most.",
      });
      expect(outputs).toEqual([]);
    });

    it("refuses a channel token on the hook reports, the friction and the diagnostics", async () => {
      const channel = { authorization: `Bearer ${CHANNEL}` };

      await expect(post({ headers: channel })).resolves.toMatchObject({
        status: 403,
      });
      await expect(postFriction({ headers: channel })).resolves.toMatchObject({
        status: 403,
      });
      await expect(
        post({
          path: "/diagnostics",
          headers: { ...channel, "content-type": "text/plain" },
        }),
      ).resolves.toEqual({ status: 403, body: "" });
      expect(reports).toEqual([]);
      expect(frictions).toEqual([]);
    });

    it.each([
      {
        refused: "a method other than POST",
        input: { method: "PUT" },
        status: 405,
      },
      {
        refused: "a body that is not plain text",
        input: { headers: { "content-type": "application/json" } },
        status: 415,
      },
      {
        refused: "another Host",
        input: { headers: { host: "localhost:1" } },
        status: 403,
      },
      {
        refused: "an Origin, as a browser sends",
        input: { headers: { origin: "https://evil.example" } },
        status: 403,
      },
      {
        refused: "no token",
        input: { headers: { authorization: "" } },
        status: 403,
      },
      {
        refused: "a token it does not know",
        input: { headers: { authorization: "Bearer guessed" } },
        status: 403,
      },
    ])(
      "refuses $refused without a word, and hands over nothing",
      async ({ input, status }) => {
        await expect(postOutput(input)).resolves.toEqual({ status, body: "" });

        expect(outputs).toEqual([]);
      },
    );
  });
});
