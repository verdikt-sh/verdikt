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

it("shows the model written on the step of another agent as it is written", () => {
  expect(
    stepSettingsOf({
      step: { agent: "codex", model: "opus", effort: "high" },
      defaults: DEFAULTS,
      models: [OPUS],
      agentNameOf: capitalized,
    }),
  ).toBe("Codex · opus · High");
});
