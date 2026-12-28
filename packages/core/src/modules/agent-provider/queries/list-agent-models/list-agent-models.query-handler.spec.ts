import { QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ListAgentModelsQuery } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.query";
import {
  FAKE_CLAUDE_CODE,
  FakeClaudeCodeAdapter,
  bootAgentProviders,
} from "@repo/core/test-utils/agent-provider-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const EVERY_EFFORT = ["low", "medium", "high", "xhigh", "max"];

const LISTING = {
  defaultModel: "sonnet",
  own: null,
  models: [
    {
      value: "claude-opus-4-8",
      displayName: "Opus 4.8",
      description: "Legacy",
      effortLevels: ["low", "high"],
      supportsFastMode: true,
      disabled: false,
      resolvedModel: null,
    },
  ],
} as const;

describe("ListAgentModelsQueryHandler", () => {
  let module: TestingModule;

  beforeEach(async () => {
    module = await bootAgentProviders(new FakeClaudeCodeAdapter([]));
  });

  afterEach(async () => {
    await module.close();
  });

  it("answers the four aliases, their effort levels and fast mode on Opus alone, without looking for claude", async () => {
    await expect(
      module
        .get(QueryBus)
        .execute(new ListAgentModelsQuery({ agent: "claude", fresh: false })),
    ).resolves.toEqual({
      complete: false,
      hooksOff: false,
      models: [
        {
          value: "fable",
          displayName: "Fable",
          description: "For the hardest tasks",
          effortLevels: EVERY_EFFORT,
          supportsFastMode: false,
          isDefault: false,
          disabled: false,
          version: null,
          older: false,
          resolvedModel: null,
        },
        {
          value: "opus",
          displayName: "Opus",
          description: "For complex tasks",
          effortLevels: EVERY_EFFORT,
          supportsFastMode: true,
          isDefault: false,
          disabled: false,
          version: null,
          older: false,
          resolvedModel: null,
        },
        {
          value: "sonnet",
          displayName: "Sonnet",
          description: "Fast and capable",
          effortLevels: EVERY_EFFORT,
          supportsFastMode: false,
          isDefault: false,
          disabled: false,
          version: null,
          older: false,
          resolvedModel: null,
        },
        {
          value: "haiku",
          displayName: "Haiku",
          description: "Fastest, for small tasks",
          effortLevels: [],
          supportsFastMode: false,
          isDefault: false,
          disabled: false,
          version: null,
          older: false,
          resolvedModel: null,
        },
      ],
    });
  });

  it("answers only the model of the own settings of Codex when its program is not there", async () => {
    await expect(
      module
        .get(QueryBus)
        .execute(new ListAgentModelsQuery({ agent: "codex", fresh: true })),
    ).resolves.toMatchObject({
      models: [{ value: "default", isDefault: true }],
      complete: false,
      hooksOff: false,
    });
  });

  it("hands out a list a caller cannot change for the next one", async () => {
    const bus = module.get(QueryBus);
    const first = await bus.execute(
      new ListAgentModelsQuery({ agent: "claude", fresh: false }),
    );
    first.models[0]?.effortLevels.pop();

    const second = await bus.execute(
      new ListAgentModelsQuery({ agent: "claude", fresh: false }),
    );

    expect(second.models[0]?.effortLevels).toEqual(EVERY_EFFORT);
  });
});

describe("ListAgentModelsQueryHandler, asked for a fresh list", () => {
  it("waits for the probe and answers what Claude Code lists, merged with the aliases", async () => {
    const port = new FakeClaudeCodeAdapter([FAKE_CLAUDE_CODE], LISTING);
    const module = await bootAgentProviders(port);
    const bus = module.get(QueryBus);

    const fresh = await bus.execute(
      new ListAgentModelsQuery({ agent: "claude", fresh: true }),
    );
    const kept = await bus.execute(
      new ListAgentModelsQuery({ agent: "claude", fresh: false }),
    );

    expect(port.probed).toEqual([FAKE_CLAUDE_CODE.path]);
    expect(fresh.complete).toBe(true);
    expect(fresh.models.map((model) => model.value)).toEqual([
      "fable",
      "opus",
      "sonnet",
      "haiku",
      "claude-opus-4-8",
    ]);
    expect(fresh.models.at(-1)).toEqual({
      value: "claude-opus-4-8",
      displayName: "Opus 4.8",
      description: "Legacy",
      effortLevels: ["low", "high"],
      supportsFastMode: true,
      isDefault: false,
      disabled: false,
      version: "4.8",
      older: true,
      resolvedModel: null,
    });
    expect(
      fresh.models.filter((model) => model.isDefault).map((m) => m.value),
    ).toEqual(["sonnet"]);
    expect(kept).toEqual(fresh);
    await module.close();
  });

  it("answers the four aliases when Claude Code is too old to list its models", async () => {
    const module = await bootAgentProviders(
      new FakeClaudeCodeAdapter([FAKE_CLAUDE_CODE], "unsupported"),
    );

    const fresh = await module
      .get(QueryBus)
      .execute(new ListAgentModelsQuery({ agent: "claude", fresh: true }));

    expect(fresh.complete).toBe(false);
    expect(fresh.models).toHaveLength(4);
    await module.close();
  });
});
