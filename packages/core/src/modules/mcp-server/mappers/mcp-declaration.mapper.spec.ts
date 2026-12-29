import { declarationsOf } from "@repo/core/modules/mcp-server/mappers/mcp-declaration.mapper";
import { describe, expect, it } from "vitest";

const PROJECT = {
  origin: "project",
  root: "/repo",
  file: ".verdikt/mcp.yaml",
} as const;

const ALIAS_BOMB = [
  "a: &a [x, x, x, x, x, x, x, x, x]",
  "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]",
  "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]",
  "d: [*c, *c, *c, *c, *c, *c, *c, *c, *c]",
].join("\n");

describe("declarationsOf", () => {
  it("reads a remote server by its URL and a local one by its command, args and secrets", () => {
    const read = declarationsOf(
      [
        "servers:",
        "  linear:",
        "    url: https://mcp.linear.app/mcp",
        "  sentry:",
        "    command: npx",
        "    args: [-y, '@sentry/mcp-server']",
        "    secrets: [SENTRY_TOKEN]",
      ].join("\n"),
      PROJECT,
    );

    expect(read).toEqual({
      problem: null,
      servers: [
        {
          kind: "remote",
          name: "linear",
          origin: "project",
          url: "https://mcp.linear.app/mcp",
        },
        {
          kind: "local",
          name: "sentry",
          origin: "project",
          root: "/repo",
          file: ".verdikt/mcp.yaml",
          command: "npx",
          args: ["-y", "@sentry/mcp-server"],
          secrets: ["SENTRY_TOKEN"],
        },
      ],
    });
  });

  it("reads no server from an empty file", () => {
    expect(declarationsOf("", { ...PROJECT, origin: "personal" })).toEqual({
      servers: [],
      problem: null,
    });
  });

  it.each([
    ["servers: [", "The YAML is not valid."],
    [ALIAS_BOMB, "The YAML is not valid."],
    [
      "servers:\n  linear:\n    url: https://a.example\n    command: npx\n",
      "servers.linear: a server has a url: or a command:, not both",
    ],
    [
      "servers:\n  linear:\n    url: http://mcp.linear.app/mcp\n",
      "servers.linear.url: a remote server is reached over https://",
    ],
    [
      "servers:\n  linear:\n    url: https://a.example\n    secrets: [TOKEN]\n",
      "servers.linear: a remote server signs in and takes no secrets:",
    ],
    [
      "servers:\n  'the linear':\n    url: https://a.example\n",
      "servers.the linear: an MCP server name holds only letters, digits, - and _, at most 64",
    ],
    [
      "servers:\n  sentry:\n    command: npx\n    secrets: [sentry-token]\n",
      "servers.sentry.secrets.0: a secret is named like an environment variable, such as SENTRY_TOKEN",
    ],
    [
      "servers:\n  sentry:\n    command: npx\n    env: {}\n",
      'servers.sentry: Unrecognized key: "env"',
    ],
  ])("refuses %j and says why", (text, problem) => {
    expect(declarationsOf(text, PROJECT)).toEqual({
      servers: [],
      problem,
    });
  });
});
