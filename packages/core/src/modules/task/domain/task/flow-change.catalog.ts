import { CHECKOUT_KEY_LINES } from "@repo/core/modules/task/domain/task/flow-checkout-key.catalog";

export interface FlowChangeText {
  flow: string;
  request: string;
  flowPath: string;
  scripts: readonly string[];
  checkout: string;
  branch: string | null;
}

export function flowChangeTitle({
  flow,
  request,
}: Pick<FlowChangeText, "flow" | "request">): string {
  return `Change /${flow}: ${request}`;
}

export function flowChangePrompt(text: FlowChangeText): string {
  const scripts =
    text.scripts.length === 0 ? "none yet" : text.scripts.join(", ");
  const branch =
    text.branch === null ? "a detached HEAD" : `the branch ${text.branch}`;
  return [
    `You are changing the Verdikt flow /${text.flow}. The user asked:`,
    "",
    ...text.request.split("\n").map((line) => `> ${line}`),
    "",
    `Files: ${text.flowPath} and the scripts its steps run: ${scripts}.`,
    `You are in ${text.checkout}, on ${branch}. Change only these, plus a`,
    "new script beside them if no existing one fits. Commit and push",
    "nothing: the user tries the change, then pushes it.",
    "",
    "How flows work: a flow is one YAML file, in <repo>/.verdikt/flows/",
    "(shared through git), ~/.verdikt/flows/ (personal) or flows/ of the",
    "organisation's plugin repo. Verdikt reads a project flow at",
    "origin/HEAD; your edit shows as local changes until the user pushes it.",
    "Each step runs a skill in a new agent session, a script or another",
    "flow, in the task's worktree. Steps pass data through outputs and",
    "files, never through conversations.",
    ...CHECKOUT_KEY_LINES,
  ].join("\n");
}

export function flowChangeAddition(): string {
  return flowChangePrompt({
    flow: "{flow}",
    request: "{request}",
    flowPath: "{flow_file}",
    scripts: ["{scripts}"],
    checkout: "{checkout}",
    branch: "{branch}",
  });
}
