import type { AgentModel, FlowDefaults } from "@repo/sdk";
import { expect, it } from "vitest";

import { AGENTS } from "~/__tests__/agents";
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
      played: { agent: "claude", model: "default" },
      agents: AGENTS,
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
      played: { agent: "claude", model: "default" },
      agents: AGENTS,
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
      played: { agent: "claude", model: "default" },
      agents: AGENTS,
      models,
      agentNameOf: capitalized,
    }),
  ).toBe(shown);
});

it("leaves out a model of another agent, on a step the default agent plays", () => {
  expect(
    stepSettingsOf({
      step: { agent: null, model: null, effort: "high" },
      defaults: DEFAULTS,
      played: { agent: "codex", model: "default" },
      agents: AGENTS,
      models: [GPT],
      agentNameOf: capitalized,
    }),
  ).toBe("High");
});

it("gives a step that names its agent the model of the flow when it is one of that agent", () => {
  expect(
    stepSettingsOf({
      step: { agent: "claude", model: null, effort: null },
      defaults: DEFAULTS,
      played: { agent: "codex", model: "default" },
      agents: AGENTS,
      models: [OPUS],
      agentNameOf: capitalized,
    }),
  ).toBe("Claude · Opus");
});

it("leaves out the effort of an agent's own model that takes none", () => {
  const own = { ...GPT, value: "default", effortLevels: [] };
  const shown = {
    defaults: { ...DEFAULTS, effort: "high" as const },
    played: { agent: "codex", model: "default" },
    agents: AGENTS,
    models: [own],
    agentNameOf: capitalized,
  };

  expect(
    stepSettingsOf({
      ...shown,
      step: { agent: null, model: null, effort: null },
    }),
  ).toBe("Default");
  expect(
    stepSettingsOf({
      ...shown,
      step: { agent: "codex", model: null, effort: "low" },
    }),
  ).toBe("Codex · Default");
});

it("shows the effort the model runs at when it lacks the one asked", () => {
  expect(
    stepSettingsOf({
      step: { agent: "codex", model: "gpt-5.5", effort: "ultra" },
      defaults: DEFAULTS,
      played: { agent: "claude", model: "default" },
      agents: AGENTS,
      models: [GPT],
      agentNameOf: capitalized,
    }),
  ).toBe("Codex · GPT-5.5 · High");
});

it("shows the model and the effort kept for the agent that plays the step", () => {
  expect(
    stepSettingsOf({
      step: { agent: null, model: null, effort: "high" },
      defaults: DEFAULTS,
      played: { agent: "codex", model: "gpt-5.5" },
      agents: AGENTS,
      models: [GPT],
      agentNameOf: capitalized,
    }),
  ).toBe("GPT-5.5 · High");
});
