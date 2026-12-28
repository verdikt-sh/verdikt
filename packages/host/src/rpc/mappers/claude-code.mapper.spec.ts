import type { FindClaudeCodeResponseDto } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.response.dto";
import type { ListClaudeModelsResponseDto } from "@repo/core/modules/claude-code/queries/list-claude-models/list-claude-models.response.dto";
import {
  toClaudeCode,
  toClaudeModels,
  toListClaudeModelsQuery,
} from "@repo/host/rpc/mappers/claude-code.mapper";
import type { ClaudeCode, ClaudeModels } from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

it("describes an installation the same way in core and in the contract", () => {
  expectTypeOf<ClaudeCode>().toEqualTypeOf<FindClaudeCodeResponseDto>();
});

it("passes the installation through, version or not", () => {
  expect(
    toClaudeCode({
      installation: {
        agent: "Claude",
        path: "/opt/homebrew/bin/claude",
        version: "2.4.1",
      },
    }),
  ).toEqual({
    installation: {
      agent: "Claude",
      path: "/opt/homebrew/bin/claude",
      version: "2.4.1",
    },
  });
  expect(
    toClaudeCode({
      installation: {
        agent: "Claude",
        path: "/opt/homebrew/bin/claude",
        version: null,
      },
    }),
  ).toEqual({
    installation: {
      agent: "Claude",
      path: "/opt/homebrew/bin/claude",
      version: null,
    },
  });
});

it("says when there is no installation", () => {
  expect(toClaudeCode({ installation: null })).toEqual({ installation: null });
});

it("describes a model list the same way in core and in the contract", () => {
  expectTypeOf<ClaudeModels>().toEqualTypeOf<ListClaudeModelsResponseDto>();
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
    toClaudeModels({
      models: [opus, haiku],
      source: "claude-code",
      hooksOff: false,
    }),
  ).toEqual({ models: [opus, haiku], source: "claude-code", hooksOff: false });
  expect(
    toClaudeModels({ models: [], source: "aliases", hooksOff: false }),
  ).toEqual({
    models: [],
    source: "aliases",
    hooksOff: false,
  });
});

it.each([true, false])("asks for a fresh list or not: %s", (fresh) => {
  expect(toListClaudeModelsQuery({ fresh }).props).toEqual({ fresh });
});
