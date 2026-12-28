import type { FindAgentResponseDto } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.response.dto";
import type { ListAgentModelsResponseDto } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.response.dto";
import type { ListAgentsResponseDto } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.response.dto";
import {
  toAgentList,
  toAgentModels,
  toFindAgentQuery,
  toFoundAgent,
  toListAgentModelsQuery,
} from "@repo/host/rpc/mappers/agent-provider.mapper";
import type { AgentList, AgentModels, FoundAgent } from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

it("describes an agent the same way in core and in the contract", () => {
  expectTypeOf<AgentList>().toEqualTypeOf<ListAgentsResponseDto>();
});

it("passes each agent through, field by field", () => {
  const codex = {
    id: "codex",
    label: "Codex",
    shortLabel: "Codex",
    icon: "M0 0h24",
    command: "codex",
    installCommand: "npm install -g @openai/codex",
    capabilities: ["unattended" as const],
    permissionModes: [
      { mode: "ask" as const, label: "Ask", description: "Asks first" },
    ],
    newLineKeys: null,
    skillSign: null,
    fastModeCost: "uses more of your allowance",
    modelPrefixes: ["gpt"],
    ownPreferences: false,
  };

  expect(toAgentList({ agents: [codex] })).toEqual({ agents: [codex] });
});

it("asks for the agent named", () => {
  expect(toFindAgentQuery({ agent: "codex" }).props).toEqual({
    agent: "codex",
  });
});

it("describes an installation the same way in core and in the contract", () => {
  expectTypeOf<FoundAgent>().toEqualTypeOf<FindAgentResponseDto>();
});

it("passes the installation through, version or not", () => {
  expect(
    toFoundAgent({
      installation: { path: "/opt/homebrew/bin/claude", version: "2.4.1" },
    }),
  ).toEqual({
    installation: { path: "/opt/homebrew/bin/claude", version: "2.4.1" },
  });
  expect(
    toFoundAgent({
      installation: { path: "/opt/homebrew/bin/claude", version: null },
    }),
  ).toEqual({
    installation: { path: "/opt/homebrew/bin/claude", version: null },
  });
});

it("says when there is no installation", () => {
  expect(toFoundAgent({ installation: null })).toEqual({ installation: null });
});

it("describes a model list the same way in core and in the contract", () => {
  expectTypeOf<AgentModels>().toEqualTypeOf<ListAgentModelsResponseDto>();
});

it("passes each model through, field by field", () => {
  const haiku = {
    value: "haiku",
    displayName: "Haiku",
    description: null,
    effortLevels: [],
    supportsFastMode: false,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
  };
  const opus = {
    value: "opus",
    displayName: "Opus",
    description: "The most capable",
    effortLevels: ["low" as const, "max" as const],
    supportsFastMode: true,
    isDefault: true,
    disabled: true,
    version: "5.5",
    older: true,
    resolvedModel: "claude-opus-5-5",
  };

  expect(
    toAgentModels({
      models: [opus, haiku],
      complete: true,
      hooksOff: false,
    }),
  ).toEqual({ models: [opus, haiku], complete: true, hooksOff: false });
  expect(
    toAgentModels({ models: [], complete: false, hooksOff: false }),
  ).toEqual({
    models: [],
    complete: false,
    hooksOff: false,
  });
});

it.each([true, false])("asks for a fresh list or not: %s", (fresh) => {
  expect(toListAgentModelsQuery({ agent: "claude", fresh }).props).toEqual({
    agent: "claude",
    fresh,
  });
});
