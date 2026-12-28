import type { AgentModel, FlowDefaults, FlowStep } from "@repo/sdk";
import { expect, it } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { capitalized } from "~/lib/capitalized";
import { modelsLeftOut, stepSettingsOf } from "~/lib/step-settings";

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

const FLOW_STEP: FlowStep = {
  id: "plan",
  kind: "skill",
  next: [],
  skill: "plan",
  args: null,
  description: null,
  transition: "waits",
  model: null,
  effort: null,
  problem: null,
  place: null,
  takesLaunchText: false,
  agent: null,
  with: null,
  arguments: null,
  tools: [],
  confirm: false,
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
      byDefault: "claude",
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
      byDefault: "claude",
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
      byDefault: "claude",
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
      byDefault: "codex",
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
      byDefault: "codex",
      agents: AGENTS,
      models: [OPUS],
      agentNameOf: capitalized,
    }),
  ).toBe("Claude · Opus");
});

it("names once each model the playing agent does not have", () => {
  const flow = {
    steps: [
      { ...FLOW_STEP, model: null },
      { ...FLOW_STEP, model: "sonnet" },
      { ...FLOW_STEP, model: "gpt-5.5" },
      { ...FLOW_STEP, model: null },
      { ...FLOW_STEP, kind: "script" as const, model: null },
      { ...FLOW_STEP, agent: "claude", model: "haiku" },
    ],
    defaults: DEFAULTS,
  };

  expect(
    modelsLeftOut(flow, {
      played: { agent: "codex", model: "gpt-5.5" },
      agents: AGENTS,
    }),
  ).toEqual(["opus", "sonnet"]);
  expect(
    modelsLeftOut(flow, {
      played: { agent: "claude", model: "opus" },
      agents: AGENTS,
    }),
  ).toEqual(["gpt-5.5"]);
});
