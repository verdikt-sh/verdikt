import type { CommandsOf } from "./command-card.js";
import type { flowSecretContract } from "./flow-secret.contract.js";

export const flowSecretCommands = {
  list: {
    command: "secret list",
    help: "List the names of the secrets flows can use, never their value",
    also: ["tokens", "api keys", "credentials"],
    effect: "read",
    example: "verdikt secret list",
  },
  listInEverySpace: { partOf: "secret list", effect: "read" },
  set: {
    command: "secret set <name>",
    help: "Keep a secret for flows, its value typed out of sight",
    also: ["add a token"],
    options: {
      flow: {
        value: "flow",
        many: true,
        help: "A flow that may use it, every one for a new secret by default",
      },
      tool: {
        value: "tool",
        many: true,
        help: "A tool that may use it, beside those that already do",
      },
      "every-flow": { help: "Let every flow use a secret kept for some" },
      stdin: { help: "Read the value from standard input" },
      organization: {
        value: "organization",
        help: "The organization the secret is kept for, the one shown by default; personal for none, all for every organization and personal",
      },
    },
    effect: "ask",
    asks: "widens-rights",
    question: "keep on this device the secret",
    done: "Set",
    undo: "secret delete <name>",
    example: "verdikt secret set NPM_TOKEN --flow release",
  },
  delete: {
    command: "secret delete <name>",
    help: "Delete a secret from this device",
    also: ["remove a token"],
    options: {
      organization: {
        value: "organization",
        help: "The organization the secret is kept for, the one shown by default; personal for none, all for every organization and personal",
      },
    },
    effect: "ask",
    asks: "cannot-undo",
    question: "delete the secret",
    done: "Deleted",
    example: "verdikt secret delete NPM_TOKEN",
  },
  keepInFile: {
    command: "secret keep-in-file",
    help: "Keep secrets in a private file, when there is no keychain",
    effect: "ask",
    asks: "widens-rights",
    question: "keep the secrets of flows in a private file",
    done: "Secrets are kept in a private file",
    example: "verdikt secret keep-in-file",
  },
} as const satisfies CommandsOf<typeof flowSecretContract>;
