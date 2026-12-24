import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";

export const AGENT_COMMAND_USAGE = [
  'Usage: "$VERDIKT_COMMAND" friction "<one sentence on what slowed you down>"',
  '       "$VERDIKT_COMMAND" diagnostics',
  '       "$VERDIKT_COMMAND" output <key>=<value>...',
  '       "$VERDIKT_COMMAND" flow check <flow name>',
  '       "$VERDIKT_COMMAND" flow answer --ask <id> --choice <choice> [--by <who>] [--via <where>] [--note <text>]',
].join("\n");

export const ANSWERED_MESSAGE = "Answer recorded.";

export const OUTSIDE_SESSION_MESSAGE =
  "The verdikt command only works inside a Verdikt session.";

export const UNREACHABLE_MESSAGE = "Verdikt did not answer.";

export const ENDED_SESSION_MESSAGE = "This Verdikt session has ended.";

export const REPORTED_MESSAGE = "Friction reported.";

export const AGENT_COMMAND_SCRIPT = `"use strict";

const USAGE = ${JSON.stringify(AGENT_COMMAND_USAGE)};

function said(stream, message) {
  stream.write(message + "\\n");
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
  } catch {
    said(process.stderr, ${JSON.stringify(UNREACHABLE_MESSAGE)});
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

async function flowCheck(name) {
  const response = await posted("/flow-check", name);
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
    message === ""
      ? "Verdikt could not check the flow (HTTP " + response.status + ")."
      : message,
  );
  return 1;
}

async function main(args) {
  const [command, ...words] = args;
  if (command === "friction") {
    return friction(words);
  }
  if (command === "diagnostics" && words.length === 0) {
    return diagnostics();
  }
  if (command === "output" && words.length > 0) {
    return output(words);
  }
  if (command === "flow" && words[0] === "check" && words.length === 2) {
    return flowCheck(words[1]);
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
