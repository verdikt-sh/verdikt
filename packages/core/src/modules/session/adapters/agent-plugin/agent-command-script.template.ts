import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";

export const AGENT_COMMAND_USAGE = [
  'Usage: "$VERDIKT_COMMAND" help',
  '       "$VERDIKT_COMMAND" friction "<one sentence on what slowed you down>"',
  '       "$VERDIKT_COMMAND" diagnostics',
  '       "$VERDIKT_COMMAND" output <key>=<value>...',
  '       "$VERDIKT_COMMAND" label set <key>=<value>',
  '       "$VERDIKT_COMMAND" flow check <flow name>',
  '       "$VERDIKT_COMMAND" flow answer --ask <id> --choice <choice> [--by <who>] [--via <where>] [--note <text>]',
  '       "$VERDIKT_COMMAND" tool list|show|run|wait|check|guide',
].join("\n");

export const AGENT_COMMAND_HELP = [
  'What "$VERDIKT_COMMAND" can do, from a session or a script of Verdikt:',
  "",
  "tool         Scripts of this project you can run: find, read, run.",
  '             Start with: "$VERDIKT_COMMAND" tool list',
  '             To write one: "$VERDIKT_COMMAND" tool guide',
  "friction     Report in one sentence what slowed you down.",
  "diagnostics  The state of Verdikt, to report a problem of its own.",
  "output       Record an output of the flow step you play, as key=value.",
  "label set    Say what this task is for, as key=value. It replaces the value of the key.",
  "flow check   Whether a flow of this project can be launched.",
  "flow answer  Answer the question a flow asked this script to relay.",
].join("\n");

export const ANSWERED_MESSAGE = "Answer recorded.";

export const OUTSIDE_SESSION_MESSAGE =
  "The verdikt command only works inside a Verdikt session.";

export const UNREACHABLE_MESSAGE = "Verdikt did not answer.";

export const SANDBOXED_MESSAGE =
  "The sandbox of this session keeps this command from reaching Verdikt. Only the user can change that, by giving the task full access. Go on without this command, and tell them.";

const SANDBOX_CODES = ["EPERM", "EACCES", "ENETUNREACH"];

const CODEX_OFFLINE_VARIABLE = "CODEX_SANDBOX_NETWORK_DISABLED";

export const HOOK_TIMEOUT_MS = 1500;

const FAILED_CODE = 1;

const UNREACHED_CODE = 4;

export const ENDED_SESSION_MESSAGE = "This Verdikt session has ended.";

export const REPORTED_MESSAGE = "Friction reported.";

export const AGENT_COMMAND_SCRIPT = `"use strict";

const USAGE = ${JSON.stringify(AGENT_COMMAND_USAGE)};

let failedCode = ${String(FAILED_CODE)};

function said(stream, message) {
  stream.write(message + "\\n");
}

function isSandboxed(error) {
  const codes = [error.cause, ...(error.cause?.errors ?? [])].map(
    (cause) => cause?.code,
  );
  return (
    process.env[${JSON.stringify(CODEX_OFFLINE_VARIABLE)}] === "1" ||
    codes.some((code) => ${JSON.stringify(SANDBOX_CODES)}.includes(code))
  );
}

async function posted(path, body, type = "text/plain; charset=utf-8") {
  const url = process.env[${JSON.stringify(HOOK_URL_VARIABLE)}];
  const token = process.env[${JSON.stringify(HOOK_TOKEN_VARIABLE)}];
  if (!url || !token) {
    said(process.stderr, ${JSON.stringify(OUTSIDE_SESSION_MESSAGE)});
    return null;
  }
  let response;
  try {
    response = await fetch(url + path, {
      method: "POST",
      headers: {
        "Content-Type": type,
        Authorization: "Bearer " + token,
      },
      body,
    });
  } catch (error) {
    failedCode = ${String(UNREACHED_CODE)};
    said(
      process.stderr,
      isSandboxed(error)
        ? ${JSON.stringify(SANDBOXED_MESSAGE)}
        : ${JSON.stringify(UNREACHABLE_MESSAGE)},
    );
    return null;
  }
  if (response.status === 403) {
    const refusal = (await response.text()).trim();
    said(
      process.stderr,
      refusal === "" ? ${JSON.stringify(ENDED_SESSION_MESSAGE)} : refusal,
    );
    return null;
  }
  return response;
}

async function friction(words) {
  const response = await posted("/friction", words.join(" "));
  if (response === null) {
    return 1;
  }
  if (response.status === 204) {
    said(process.stdout, ${JSON.stringify(REPORTED_MESSAGE)});
    return 0;
  }
  const message = (await response.text()).trim();
  said(
    process.stderr,
    message === ""
      ? "Verdikt refused the friction (HTTP " + response.status + ")."
      : message,
  );
  return 1;
}

async function diagnostics() {
  const response = await posted("/diagnostics", "");
  if (response === null) {
    return 1;
  }
  if (response.status !== 200) {
    said(
      process.stderr,
      "Verdikt could not gather the diagnostics (HTTP " + response.status + ").",
    );
    return 1;
  }
  said(process.stdout, (await response.text()).trimEnd());
  return 0;
}

async function output(pairs) {
  for (const pair of pairs) {
    const response = await posted("/output", pair);
    if (response === null) {
      return 1;
    }
    if (response.status !== 204) {
      const message = (await response.text()).trim();
      said(
        process.stderr,
        message === ""
          ? "Verdikt refused the output (HTTP " + response.status + ")."
          : message,
      );
      return 1;
    }
  }
  return 0;
}

const ANSWER_FLAGS = ["--ask", "--choice", "--by", "--via", "--note"];

function answerOf(words) {
  const given = {};
  for (let at = 0; at < words.length; at += 2) {
    const flag = words[at];
    const value = words[at + 1];
    if (!ANSWER_FLAGS.includes(flag) || value === undefined || flag in given) {
      return null;
    }
    given[flag] = value;
  }
  if (!given["--ask"] || !given["--choice"]) {
    return null;
  }
  return {
    ask: given["--ask"],
    choice: given["--choice"],
    by: given["--by"] ?? null,
    via: given["--via"] ?? null,
    note: given["--note"] ?? null,
  };
}

async function flowAnswer(answer) {
  const response = await posted(
    "/answer",
    JSON.stringify(answer),
    "application/json",
  );
  if (response === null) {
    return 1;
  }
  if (response.status === 204) {
    said(process.stdout, ${JSON.stringify(ANSWERED_MESSAGE)});
    return 0;
  }
  const message = (await response.text()).trim();
  said(
    process.stderr,
    message === ""
      ? "Verdikt refused the answer (HTTP " + response.status + ")."
      : message,
  );
  return 1;
}

async function verdict(path, text, failure) {
  const response = await posted(path, text);
  if (response === null) {
    return 1;
  }
  const message = (await response.text()).trim();
  if (response.status === 200) {
    said(process.stdout, message);
    return 0;
  }
  said(
    process.stderr,
    message === "" ? failure + " (HTTP " + response.status + ")." : message,
  );
  return 1;
}

async function tool(words) {
  const response = await posted(
    "/tool",
    JSON.stringify(words),
    "application/json",
  );
  if (response === null) {
    return failedCode;
  }
  if (response.status !== 200) {
    said(
      process.stderr,
      "Verdikt could not answer (HTTP " + response.status + ").",
    );
    return ${String(FAILED_CODE)};
  }
  let reply;
  try {
    reply = await response.json();
  } catch {
    said(process.stderr, ${JSON.stringify(UNREACHABLE_MESSAGE)});
    return ${String(UNREACHED_CODE)};
  }
  const { code, out, err } = reply;
  if (err !== "") {
    said(process.stderr, err);
  }
  if (out !== "") {
    said(process.stdout, out);
  }
  return code;
}

async function hook(event) {
  const url = process.env[${JSON.stringify(HOOK_URL_VARIABLE)}];
  const token = process.env[${JSON.stringify(HOOK_TOKEN_VARIABLE)}];
  const signal = AbortSignal.timeout(${String(HOOK_TIMEOUT_MS)});
  signal.addEventListener("abort", () => process.stdin.destroy());
  try {
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(chunk);
    }
    if (url && token) {
      const response = await fetch(url + "/hook/" + event, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: Buffer.concat(chunks),
        signal,
      });
      await response.arrayBuffer();
    }
  } catch {}
  return 0;
}

async function main(args) {
  const [command, ...words] = args;
  if (command === "hook" && /^[A-Za-z]+$/.test(words[0] ?? "")) {
    return hook(words[0]);
  }
  if (["help", "--help", "-h"].includes(command)) {
    said(process.stdout, ${JSON.stringify(AGENT_COMMAND_HELP)});
    return 0;
  }
  if (command === "tool") {
    return tool(words);
  }
  if (command === "friction") {
    return friction(words);
  }
  if (command === "diagnostics" && words.length === 0) {
    return diagnostics();
  }
  if (command === "output" && words.length > 0) {
    return output(words);
  }
  if (command === "label") {
    const named = words[0] === "set" && words.length > 1 ? words.slice(1) : words;
    if (named.length === 1) {
      return verdict("/label", named[0], "Verdikt refused the label");
    }
  }
  if (command === "flow" && words[0] === "check" && words.length === 2) {
    return verdict("/flow-check", words[1], "Verdikt could not check the flow");
  }
  if (command === "flow" && words[0] === "answer") {
    const answer = answerOf(words.slice(1));
    if (answer !== null) {
      return flowAnswer(answer);
    }
  }
  said(process.stderr, USAGE);
  return 2;
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
`;
