import type { CommandsOf } from "./command-card.js";
import type { mcpServerContract } from "./mcp-server.contract.js";

export const mcpServerCommands = {
  signIn: {
    command: "mcp sign-in <server> [flow]",
    help: "Sign in, in the browser, to an MCP server a flow needs",
    also: ["oauth", "connect a tool"],
    options: {
      repo: { value: "repo", help: "The repo the flow would play in" },
      input: {
        value: "name=value",
        many: true,
        help: "An input of the flow, once per input",
      },
    },
    takes: ["run", "wait"],
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "open the browser to sign in to",
    done: "Opened the sign-in of",
    example: "verdikt mcp sign-in linear ship --repo storefront",
  },
  signInSettled: { partOf: "mcp sign-in", effect: "read" },
  signInAgain: {
    partOf: "mcp sign-in",
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "open the browser to sign in to",
  },
  signInSettledAgain: { partOf: "mcp sign-in", effect: "read" },
} as const satisfies CommandsOf<typeof mcpServerContract>;
