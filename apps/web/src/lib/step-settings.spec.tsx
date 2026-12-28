import type { AgentModel, FlowDefaults } from "@repo/sdk";
import { expect, it } from "vitest";

import { capitalized } from "~/lib/capitalized";
import { stepSettingsOf } from "~/lib/step-settings";

const OPUS: AgentModel = {
  value: "opus",
  displayName: "Opus",
  version: "4.8",
  description: null,
  isDefault: true,
  effortLevels: ["high"],
  supportsFastMode: false,
  older: false,
  disabled: false,
  resolvedModel: null,
};

const GPT: AgentModel = {
  ...OPUS,
  value: "gpt-5.5",
  displayName: "GPT-5.5",
  version: null,
};

const DEFAULTS: FlowDefaults = {
  model: "opus",
  effort: null,
  permissions: null,
  trustTools: false,
};

it("shows the model of the flow on a step of the task's agent", () => {
  expect(
    stepSettingsOf({
      step: { agent: null, model: null, effort: "high" },
      defaults: DEFAULTS,
      models: [OPUS],
      agentNameOf: capitalized,
    }),
  ).toBe("Opus · High");
});

it("shows the other agent of a step with its own default model, never the model of the flow", () => {
  expect(
    stepSettingsOf({
      step: { agent: "codex", model: null, effort: null },
      defaults: DEFAULTS,
      models: [OPUS],
      agentNameOf: capitalized,
    }),
  ).toBe("Codex · Default");
});

it.each([
  ["by its name when its agent offers it", [GPT], "Codex · GPT-5.5 · High"],
  ["as it is written otherwise", undefined, "Codex · gpt-5.5 · High"],
])("shows the model of a step of another agent %s", (_case, models, shown) => {
  expect(
    stepSettingsOf({
      step: { agent: "codex", model: "gpt-5.5", effort: "high" },
      defaults: DEFAULTS,
      models,
      agentNameOf: capitalized,
    }),
  ).toBe(shown);
});
