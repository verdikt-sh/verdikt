import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";

export const AGENT_COMMAND_USAGE =
  'Usage: "$VERDIKT_COMMAND" friction "<one sentence on what slowed you down>"';

export const OUTSIDE_SESSION_MESSAGE =
  "The friction command only works inside a Verdikt session.";

export const UNREACHABLE_MESSAGE =
  "Verdikt did not answer: the friction was not reported.";

export const ENDED_SESSION_MESSAGE =
  "This Verdikt session has ended: the friction was not reported.";

export const REPORTED_MESSAGE = "Friction reported.";

export const AGENT_COMMAND_SCRIPT = `"use strict";

const USAGE = ${JSON.stringify(AGENT_COMMAND_USAGE)};

function said(stream, message) {
  stream.write(message + "\\n");
}

async function friction(words) {
  const url = process.env[${JSON.stringify(HOOK_URL_VARIABLE)}];
  const token = process.env[${JSON.stringify(HOOK_TOKEN_VARIABLE)}];
  if (!url || !token) {
    said(process.stderr, ${JSON.stringify(OUTSIDE_SESSION_MESSAGE)});
    return 1;
  }
  let response;
  try {
    response = await fetch(url + "/friction", {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        Authorization: "Bearer " + token,
      },
      body: words.join(" "),
    });
  } catch {
    said(process.stderr, ${JSON.stringify(UNREACHABLE_MESSAGE)});
    return 1;
  }
  if (response.status === 204) {
    said(process.stdout, ${JSON.stringify(REPORTED_MESSAGE)});
    return 0;
  }
  if (response.status === 403) {
    said(process.stderr, ${JSON.stringify(ENDED_SESSION_MESSAGE)});
    return 1;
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

async function main(args) {
  const [command, ...words] = args;
  if (command !== "friction") {
    said(process.stderr, USAGE);
    return 2;
  }
  return friction(words);
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
`;
