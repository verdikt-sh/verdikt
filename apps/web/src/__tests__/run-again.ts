import type { RunAgainView } from "@repo/sdk";

export const SAME_LABELS: Pick<RunAgainView, "otherLabels" | "newTask"> = {
  otherLabels: [],
  newTask: {
    repoId: "0190a4c0-0000-7000-8000-0000000000a1",
    prompt: "/ship",
    inputs: { client: "acme" },
    from: "base",
    choices: {
      model: "opus",
      effort: "high",
      permissionMode: "ask",
      fastMode: false,
    },
    stepsAgent: null,
    agents: ["claude"],
    onCheckout: false,
    secrets: [],
  },
};
