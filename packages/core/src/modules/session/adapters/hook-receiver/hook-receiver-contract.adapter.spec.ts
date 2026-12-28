import { once } from "node:events";

import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import type {
  FlowCheckVerdict,
  LabelVerdict,
  FrictionArrival,
  HookReceiverPort,
  HookReport,
  OutputArrival,
  OutputVerdict,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { NodeHttpHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/node-http-hook-receiver.adapter";
import { afterEach, describe, expect, it, vi } from "vitest";

interface Receiver {
  port: HookReceiverPort;
  send: (input: {
    url: string;
    token: string;
    event: string;
    body: unknown;
  }) => Promise<void>;
  report: (input: {
    url: string;
    token: string;
    text: string;
  }) => Promise<FrictionOutcome>;
  flowCheck: (input: {
    url: string;
    token: string;
    name: string;
  }) => Promise<FlowCheckVerdict | null>;
  label: (input: {
    url: string;
    token: string;
    text: string;
  }) => Promise<LabelVerdict | null>;
  diagnostics: (input: {
    url: string;
    token: string;
  }) => Promise<string | null>;
  output: (input: {
    url: string;
    token: string;
    text: string;
  }) => Promise<OutputOutcome>;
  tool: (input: {
    url: string;
    token: string;
    words: readonly string[];
    left: AbortSignal;
  }) => Promise<ToolReply | null>;
}

type FrictionOutcome = "accepted" | "unknown token" | { refused: string };

type OutputOutcome = "accepted" | "unknown token" | { refused: string };

function real(): Receiver {
  return {
    port: new NodeHttpHookReceiverAdapter(),
    send: async ({ url, token, event, body }) => {
      await fetch(`${url}/hook/${event}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
    },
    report: async ({ url, token, text }) => {
      const answer = await fetch(`${url}/friction`, {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${token}`,
        },
        body: text,
      });
      const message = await answer.text();
      if (answer.status === 204) {
        return "accepted";
      }
      return answer.status === 403 ? "unknown token" : { refused: message };
    },
    diagnostics: async ({ url, token }) => {
      const answer = await fetch(`${url}/diagnostics`, {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${token}`,
        },
      });
      return answer.status === 403 ? null : answer.text();
    },
    label: async ({ url, token, text: asked }) => {
      const answer = await fetch(`${url}/label`, {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${token}`,
        },
        body: asked,
      });
      const text = await answer.text();
      return answer.status === 403
        ? null
        : { passed: answer.status === 200, text };
    },
    flowCheck: async ({ url, token, name }) => {
      const answer = await fetch(`${url}/flow-check`, {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${token}`,
        },
        body: name,
      });
      const text = await answer.text();
      return answer.status === 403
        ? null
        : { checked: true, passed: answer.status === 200, text };
    },
    output: async ({ url, token, text }) => {
      const answer = await fetch(`${url}/output`, {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${token}`,
        },
        body: text,
      });
      const message = await answer.text();
      if (answer.status === 204) {
        return "accepted";
      }
      return answer.status === 403 ? "unknown token" : { refused: message };
    },
    tool: async ({ url, token, words, left }) => {
      const answer = await fetch(`${url}/tool`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(words),
        signal: left,
      });
      if (answer.status === 403) {
        return null;
      }
      const reply: unknown = await answer.json();
      return reply as ToolReply;
    },
  };
}

const HERE = new AbortController().signal;

function fake(): Receiver {
  const port = new FakeHookReceiverAdapter();
  return {
    port,
    send: ({ token, event, body }) => {
      port.deliver({ token, event, body });
      return Promise.resolve();
    },
    report: ({ token, text }) => {
      const verdict = port.deliverFriction({ token, text });
      if (verdict === null) {
        return Promise.resolve("unknown token");
      }
      return Promise.resolve(
        verdict.accepted ? "accepted" : { refused: verdict.refusal },
      );
    },
    diagnostics: ({ token }) => port.askDiagnostics(token),
    label: ({ token, text }) => port.askLabel({ token, text }),
    flowCheck: ({ token, name }) => port.askFlowCheck({ token, name }),
    output: async ({ token, text }) => {
      const channelAnswer = port.deliverOutput({ token, text });
      const answer =
        channelAnswer === "unknown token"
          ? await port.deliverSessionOutput({ token, text })
          : channelAnswer;
      if (typeof answer === "string") {
        return answer;
      }
      return answer.accepted ? "accepted" : { refused: answer.refusal };
    },
    tool: ({ token, words, left }) => port.askTool(token, { words, left }),
  };
}

describe.each([
  ["NodeHttpHookReceiverAdapter", real],
  ["FakeHookReceiverAdapter", fake],
])("%s", (_name, make) => {
  let receiver: Receiver;

  afterEach(async () => {
    await receiver.port.close();
  });

  function channel(token: string): string[] {
    const arrivals: string[] = [];
    receiver.port.admitChannel(token, {
      onCommand: null,
      onLabel: null,
      onOutput: (text): OutputVerdict => {
        arrivals.push(text);
        return text.startsWith("refuse")
          ? {
              accepted: false,
              refusal: "A step records 100 outputs at most.",
              reason: "too-many",
            }
          : { accepted: true, refusal: null };
      },
      onAnswer: null,
      onTool: null,
    });
    return arrivals;
  }

  async function listening(): Promise<{
    url: string;
    reports: HookReport[];
    frictions: FrictionArrival[];
    outputs: OutputArrival[];
  }> {
    receiver = make();
    const reports: HookReport[] = [];
    const frictions: FrictionArrival[] = [];
    const outputs: OutputArrival[] = [];
    const url = await receiver.port.listen({
      commandOf: () => null,
      onReport: (report) => {
        reports.push(report);
      },
      onFriction: (arrival) => {
        frictions.push(arrival);
        return arrival.text.startsWith("refuse")
          ? {
              accepted: false,
              refusal: "Write the friction in one sentence.",
              reason: "invalid",
            }
          : { accepted: true, refusal: null };
      },
      onLabel: ({ token, text }) =>
        Promise.resolve({ passed: text !== "wrong", text: `${token} ${text}` }),
      onFlowCheck: ({ token, name }) =>
        Promise.resolve(
          token === "token-off"
            ? null
            : {
                checked: true,
                passed: name === "good",
                text: `${name} was checked`,
              },
        ),
      onTool: (token, { words }) =>
        Promise.resolve(
          token === "token-off"
            ? null
            : { code: 3, out: `${token} said`, err: words.join("|") },
        ),
      onDiagnostics: (token) =>
        Promise.resolve(token === "token-off" ? null : `state of ${token}`),
      onOutput: ({ token, text }) => {
        outputs.push({ token, text });
        if (token === "token-off") {
          return Promise.resolve(null);
        }
        return Promise.resolve(
          text.startsWith("refuse")
            ? {
                accepted: false,
                refusal: 'This step declares no output "refuse".',
                reason: "undeclared",
              }
            : { accepted: true, refusal: null },
        );
      },
    });
    return { url, reports, frictions, outputs };
  }

  it("listens on the loopback, once whatever how often it is asked", async () => {
    const { url } = await listening();

    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
    await expect(
      receiver.port.listen({
        commandOf: () => null,
        onReport: () => undefined,
        onFriction: () => ({ accepted: true, refusal: null }),
        onDiagnostics: () => Promise.resolve(null),
        onOutput: () => Promise.resolve(null),
        onLabel: () => Promise.resolve(null),
        onFlowCheck: () => Promise.resolve(null),
        onTool: () => Promise.resolve(null),
      }),
    ).resolves.toBe(url);
  });

  it("delivers the reports of an admitted token, numbered from 1 in the order they came", async () => {
    const { url, reports } = await listening();
    receiver.port.admit("token-a");

    await receiver.send({
      url,
      token: "token-a",
      event: "UserPromptSubmit",
      body: { session_id: "s" },
    });
    await receiver.send({
      url,
      token: "token-a",
      event: "Stop",
      body: { session_id: "s" },
    });

    await vi.waitFor(() => {
      expect(reports).toHaveLength(2);
    });
    expect(reports).toEqual([
      {
        token: "token-a",
        n: 1,
        event: "UserPromptSubmit",
        body: { session_id: "s" },
        bytes: 18,
      },
      {
        token: "token-a",
        n: 2,
        event: "Stop",
        body: { session_id: "s" },
        bytes: 18,
      },
    ]);
  });

  it("numbers each token on its own", async () => {
    const { url, reports } = await listening();
    receiver.port.admit("token-a");
    receiver.port.admit("token-b");

    await receiver.send({ url, token: "token-a", event: "Stop", body: {} });
    await receiver.send({ url, token: "token-b", event: "Stop", body: {} });

    await vi.waitFor(() => {
      expect(reports.map(({ token, n }) => [token, n])).toEqual([
        ["token-a", 1],
        ["token-b", 1],
      ]);
    });
  });

  it("delivers nothing for a token it never admitted or revoked", async () => {
    const { url, reports } = await listening();
    receiver.port.admit("token-a");
    receiver.port.revoke("token-a");

    await receiver.send({ url, token: "token-a", event: "Stop", body: {} });
    await receiver.send({ url, token: "token-z", event: "Stop", body: {} });

    expect(reports).toEqual([]);
  });

  it("hands over the friction an admitted token reports, and answers what the session hooks decided", async () => {
    const { url, reports, frictions } = await listening();
    receiver.port.admit("token-a");

    await expect(
      receiver.report({ url, token: "token-a", text: "the lint rule blocks" }),
    ).resolves.toBe("accepted");
    await expect(
      receiver.report({ url, token: "token-a", text: "refuse this" }),
    ).resolves.toEqual({ refused: "Write the friction in one sentence." });

    expect(frictions).toEqual([
      { token: "token-a", text: "the lint rule blocks" },
      { token: "token-a", text: "refuse this" },
    ]);
    expect(reports).toEqual([]);
  });

  it("answers an admitted token with its diagnostics, and any other with nothing", async () => {
    const { url } = await listening();
    receiver.port.admit("token-a");
    receiver.port.admit("token-off");
    receiver.port.admit("token-b");
    receiver.port.revoke("token-b");

    const answered = (token: string) => receiver.diagnostics({ url, token });

    await expect(answered("token-a")).resolves.toBe("state of token-a");
    await expect(answered("token-off")).resolves.toBeNull();
    await expect(answered("token-b")).resolves.toBeNull();
    await expect(answered("token-z")).resolves.toBeNull();
  });

  it("answers the check of a flow an admitted token asks for, and any other with nothing", async () => {
    const { url } = await listening();
    receiver.port.admit("token-a");
    receiver.port.admit("token-off");

    const checked = (token: string, name: string) =>
      receiver.flowCheck({ url, token, name });

    await expect(checked("token-a", "good")).resolves.toEqual({
      checked: true,
      passed: true,
      text: "good was checked",
    });
    await expect(checked("token-a", "bad")).resolves.toEqual({
      checked: true,
      passed: false,
      text: "bad was checked",
    });
    await expect(checked("token-off", "good")).resolves.toBeNull();
    await expect(checked("token-z", "good")).resolves.toBeNull();
  });

  it("answers the label an admitted token asks for, and any other with nothing", async () => {
    const { url } = await listening();
    receiver.port.admit("token-a");

    const labelled = (token: string, text: string) =>
      receiver.label({ url, token, text });

    await expect(labelled("token-a", "client=Acmé")).resolves.toEqual({
      passed: true,
      text: "token-a client=Acmé",
    });
    await expect(labelled("token-a", "wrong")).resolves.toEqual({
      passed: false,
      text: "token-a wrong",
    });
    await expect(labelled("token-z", "client=Acmé")).resolves.toBeNull();
  });

  describe("the words of a tool command", () => {
    const WORDS = ["run", "go", "--said", 'a "b"\né'];

    it("reach the session of the token, whole, and its reply comes back", async () => {
      const { url } = await listening();
      receiver.port.admit("token-a");
      receiver.port.admit("token-off");
      const told = (token: string) =>
        receiver.tool({ url, token, words: WORDS, left: HERE });

      await expect(told("token-a")).resolves.toEqual({
        code: 3,
        out: "token-a said",
        err: WORDS.join("|"),
      });
      await expect(told("token-off")).resolves.toBeNull();
      await expect(told("token-z")).resolves.toBeNull();
    });

    it("reach the script of a channel that takes them, and no other", async () => {
      const { url } = await listening();
      channel("channel-a");
      receiver.port.admitChannel("channel-b", {
        onOutput: () => ({ accepted: true, refusal: null }),
        onAnswer: null,
        onCommand: null,
        onLabel: null,
        onTool: ({ words }) =>
          Promise.resolve({ code: 0, out: words.join("|"), err: "" }),
      });
      const told = (token: string) =>
        receiver.tool({ url, token, words: ["list"], left: HERE });

      await expect(told("channel-a")).resolves.toBeNull();
      await expect(told("channel-b")).resolves.toEqual({
        code: 0,
        out: "list",
        err: "",
      });
    });

    it("tell when the command that sent them is gone, before its reply", async () => {
      const { url } = await listening();
      const command = new AbortController();
      let heard: AbortSignal | null = null;
      receiver.port.admitChannel("channel-b", {
        onOutput: () => ({ accepted: true, refusal: null }),
        onAnswer: null,
        onCommand: null,
        onLabel: null,
        onTool: async ({ left }) => {
          heard = left;
          await once(left, "abort");
          return { code: 0, out: "", err: "" };
        },
      });

      const told = receiver
        .tool({ url, token: "channel-b", words: [], left: command.signal })
        .catch(() => null);
      await vi.waitFor(() => {
        expect(heard).not.toBeNull();
      });
      command.abort();

      await vi.waitFor(() => {
        expect(heard?.aborted).toBe(true);
      });
      await told;
    });
  });

  it("refuses the friction of a token it never admitted or revoked", async () => {
    const { url, frictions } = await listening();
    receiver.port.admit("token-a");
    receiver.port.revoke("token-a");

    await expect(
      receiver.report({ url, token: "token-a", text: "slow" }),
    ).resolves.toBe("unknown token");
    await expect(
      receiver.report({ url, token: "token-z", text: "slow" }),
    ).resolves.toBe("unknown token");
    expect(frictions).toEqual([]);
  });

  describe("an output", () => {
    it("hands over each text a channel token posts, whole, and answers what the channel decided", async () => {
      const { url, reports } = await listening();
      const arrivals = channel("channel-a");

      await expect(
        receiver.output({
          url,
          token: "channel-a",
          text: "pr_url=https://example.test/pr/1?a=b",
        }),
      ).resolves.toBe("accepted");
      await expect(
        receiver.output({ url, token: "channel-a", text: "refuse=é" }),
      ).resolves.toEqual({ refused: "A step records 100 outputs at most." });

      expect(arrivals).toEqual([
        "pr_url=https://example.test/pr/1?a=b",
        "refuse=é",
      ]);
      expect(reports).toEqual([]);
    });

    it("hands the output of a session token to its handler, and answers what it decided", async () => {
      const { url, outputs } = await listening();
      receiver.port.admit("token-a");
      receiver.port.admit("token-off");

      await expect(
        receiver.output({ url, token: "token-a", text: "pr_url=x" }),
      ).resolves.toBe("accepted");
      await expect(
        receiver.output({ url, token: "token-a", text: "refuse=x" }),
      ).resolves.toEqual({ refused: 'This step declares no output "refuse".' });
      await expect(
        receiver.output({ url, token: "token-off", text: "a=b" }),
      ).resolves.toBe("unknown token");
      expect(outputs).toEqual([
        { token: "token-a", text: "pr_url=x" },
        { token: "token-a", text: "refuse=x" },
        { token: "token-off", text: "a=b" },
      ]);
    });

    it("refuses the output of a token it never admitted or revoked", async () => {
      const { url } = await listening();
      const arrivals = channel("channel-a");
      receiver.port.revoke("channel-a");

      await expect(
        receiver.output({ url, token: "channel-a", text: "a=b" }),
      ).resolves.toBe("unknown token");
      await expect(
        receiver.output({ url, token: "token-z", text: "a=b" }),
      ).resolves.toBe("unknown token");
      expect(arrivals).toEqual([]);
    });

    it("gives a channel token nothing a session token gets", async () => {
      const { url, reports, frictions } = await listening();
      channel("channel-a");

      await receiver.send({
        url,
        token: "channel-a",
        event: "Stop",
        body: {},
      });
      await expect(
        receiver.report({ url, token: "channel-a", text: "slow" }),
      ).resolves.toBe("unknown token");
      await expect(
        receiver.diagnostics({ url, token: "channel-a" }),
      ).resolves.toBeNull();
      expect(reports).toEqual([]);
      expect(frictions).toEqual([]);
    });
  });
});
