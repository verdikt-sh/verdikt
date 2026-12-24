import { CHECKOUT_KEY_LINES } from "@repo/core/modules/task/domain/task/flow-checkout-key.catalog";

export interface FlowNewCopy {
  file: string;
  shown: string;
  scripts: readonly string[];
}

export interface FlowNewText {
  flow: string;
  request: string;
  file: string;
  shown: string;
  dir: string;
  copy: FlowNewCopy | null;
  checkout: string;
  branch: string | null;
}

export function flowNewTitle({
  flow,
  request,
}: Pick<FlowNewText, "flow" | "request">): string {
  return `New /${flow}: ${request}`;
}

function copyLines(copy: FlowNewCopy | null): string[] {
  if (copy === null) {
    return [];
  }
  const scripts =
    copy.scripts.length === 0
      ? "It runs no script."
      : `Copy the scripts it runs too: ${copy.scripts.join(", ")}.`;
  return [
    `Start from a copy of the flow ${copy.shown} (${copy.file}).`,
    scripts,
    "",
  ];
}

export function flowNewPrompt(text: FlowNewText): string {
  return promptWith(text, copyLines(text.copy));
}

export function flowNewAddition(): string {
  return promptWith(
    {
      flow: "{flow}",
      request: "{request}",
      file: "{flow_file}",
      shown: "{place}",
      dir: "{flow_folder}",
      checkout: "{checkout}",
      branch: "{branch}",
    },
    [
      "{only when the flow starts from a copy}",
      ...copyLines({
        file: "{copied_file}",
        shown: "{copied_flow}",
        scripts: ["{copied_scripts}"],
      }),
    ],
  );
}

function promptWith(
  text: Omit<FlowNewText, "copy">,
  copy: readonly string[],
): string {
  const branch =
    text.branch === null ? "a detached HEAD" : `the branch ${text.branch}`;
  return [
    `You are writing a new Verdikt flow, /${text.flow}. The user asked:`,
    "",
    ...text.request.split("\n").map((line) => `> ${line}`),
    "",
    `Write it in ${text.shown}, at ${text.file}. A script it runs`,
    `lives beside it, its path relative to ${text.dir}.`,
    ...copy,
    `You are in ${text.checkout}, on ${branch}. Write only the flow`,
    "and its scripts. Commit and push nothing: the user tries the",
    "flow, then shares it.",
    "",
    "The user watches the flow's graph fill from the file: save it",
    "after each step you add, so it always parses.",
    "",
    "How flows work: a flow is one YAML file whose name is the flow's",
    "name. It may hold a description, defaults for every step (model,",
    "effort, permissions), inputs, a title for its task, and steps.",
    "The title takes text and inputs only, in quotes, since YAML drops",
    'what follows " #": title: "Fix #${{ inputs.issue }}".',
    "Each step runs a skill",
    "the repo offers (skill: <name>, with args, then: goes-on or",
    "waits), a script (run: ./scripts/<file>), a question (ask:) or",
    "a choice between variants (choose:), in a new agent session of",
    "the task. Steps pass data through outputs and files, never",
    "through conversations.",
    ...CHECKOUT_KEY_LINES,
  ].join("\n");
}
