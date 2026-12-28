import type { AgentModel, AgentModels } from "@repo/sdk";
import { effortSchema, permissionModeSchema } from "@repo/sdk/preference";
import { describe, expect, it } from "vitest";

import { CLAUDE, CODEX } from "~/__tests__/agents";
import {
  effortChoicesOf,
  startChoiceOf,
  fastModeOf,
  modelChoicesOf,
  modelOf,
  olderModelChoicesOf,
  permissionChoicesOf,
  withEffort,
} from "~/lib/choices";

type Models = readonly AgentModel[] | undefined;

function model(value: string, more: Partial<AgentModel> = {}): AgentModel {
  return {
    value,
    displayName: value.toUpperCase(),
    description: null,
    effortLevels: [],
    supportsFastMode: false,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
    ...more,
  };
}

const OPUS = model("opus", {
  displayName: "Opus",
  description: "For complex tasks",
  supportsFastMode: true,
});
const HAIKU = model("haiku", { displayName: "Haiku" });

function newChoicesOf(models: Models) {
  return modelChoicesOf({ models, agent: CLAUDE });
}

function olderChoicesOf(models: Models) {
  return olderModelChoicesOf({ models, agent: CLAUDE });
}

describe("modelChoicesOf", () => {
  it("names each model the way the host does, in the host's order", () => {
    expect(newChoicesOf([OPUS, HAIKU])).toEqual([
      { value: "opus", label: "Opus", description: "For complex tasks" },
      { value: "haiku", label: "Haiku", description: null },
    ]);
  });

  it("leaves out a model the host marks disabled", () => {
    expect(newChoicesOf([OPUS, model("sonnet", { disabled: true })])).toEqual([
      { value: "opus", label: "Opus", description: "For complex tasks" },
    ]);
  });

  it("marks the model Claude Code uses by default, after its description", () => {
    expect(
      newChoicesOf([
        { ...OPUS, isDefault: true },
        model("claude-opus-4-8", { displayName: "Opus 4.8" }),
      ]),
    ).toEqual([
      {
        value: "opus",
        label: "Opus",
        description: "For complex tasks · Default in Claude Code",
      },
      { value: "claude-opus-4-8", label: "Opus 4.8", description: null },
    ]);
  });

  it("says once that the model comes from the agent's own settings", () => {
    expect(
      newChoicesOf([
        {
          ...HAIKU,
          displayName: "Default",
          description: "The model of your Codex settings",
          isDefault: true,
        },
      ]),
    ).toEqual([
      {
        value: "haiku",
        label: "Default",
        description: "The model of your Codex settings",
      },
    ]);
  });

  it("marks a default model that has no description", () => {
    expect(newChoicesOf([{ ...HAIKU, isDefault: true }])).toEqual([
      {
        value: "haiku",
        label: "Haiku",
        description: "Default in Claude Code",
      },
    ]);
  });

  it("offers nothing while the list has not arrived", () => {
    expect(newChoicesOf(undefined)).toEqual([]);
    expect(olderChoicesOf(undefined)).toEqual([]);
  });

  it("shows the version an alias points to beside its name", () => {
    expect(newChoicesOf([{ ...OPUS, version: "5.5" }])).toEqual([
      {
        value: "opus",
        label: "Opus",
        detail: "5.5",
        description: "For complex tasks",
      },
    ]);
  });

  it("keeps the older models apart, without the disabled ones", () => {
    const models = [
      OPUS,
      model("claude-opus-4-8", {
        displayName: "Opus 4.8",
        version: "4.8",
        older: true,
        isDefault: true,
      }),
      model("claude-opus-4-7", { older: true, disabled: true }),
    ];

    expect(newChoicesOf(models)).toEqual([
      { value: "opus", label: "Opus", description: "For complex tasks" },
    ]);
    expect(olderChoicesOf(models)).toEqual([
      {
        value: "claude-opus-4-8",
        label: "Opus 4.8",
        description: "Default in Claude Code",
      },
    ]);
  });
});

const SONNET = model("claude-sonnet-4-6", {
  displayName: "Sonnet 4.6",
  effortLevels: ["medium", "high"],
});
const LISTED: AgentModels = {
  models: [
    { ...OPUS, effortLevels: ["low", "medium", "high"] },
    HAIKU,
    SONNET,
    model("claude-haiku-4-5", { disabled: true }),
  ],
  complete: true,
  hooksOff: false,
};
const ALIASES: AgentModels = {
  models: [OPUS, HAIKU],
  complete: false,
  hooksOff: false,
};

describe("modelOf", () => {
  it("finds a model by its value, then by its value without [1m]", () => {
    expect(modelOf("opus", [OPUS, HAIKU])).toBe(OPUS);
    expect(modelOf("opus[1m]", [OPUS, HAIKU])).toBe(OPUS);
    const ownRow = model("opus[1m]");
    expect(modelOf("opus[1m]", [OPUS, ownRow])).toBe(ownRow);
  });

  it("finds the alias that points to a model named by its full id", () => {
    const alias = { ...OPUS, resolvedModel: "claude-opus-5-5" };

    expect(modelOf("claude-opus-5-5", [HAIKU, alias])).toBe(alias);
    expect(modelOf("claude-opus-5-5[1m]", [HAIKU, alias])).toBe(alias);
  });

  it("finds nothing for an unknown model, or while the list has not arrived", () => {
    expect(modelOf("claude-opus-4-1", [OPUS])).toBeNull();
    expect(modelOf("opus", undefined)).toBeNull();
  });
});

describe("effortChoicesOf", () => {
  it("offers only the levels of the chosen model, in order, with no description but Default on the default effort", () => {
    expect(effortChoicesOf(SONNET, { kept: "high", models: [] })).toEqual([
      { value: "medium", label: "Medium", description: null },
      { value: "high", label: "High", description: "Default" },
    ]);
  });

  it("marks as Default the level a model uses for a default effort it lacks", () => {
    expect(
      effortChoicesOf(SONNET, { kept: "max", models: [] }).map(
        (choice) => choice.description,
      ),
    ).toEqual([null, "Default"]);
  });

  it("offers the five levels while the model is unknown, and no Default while the preferences have not arrived", () => {
    expect(
      effortChoicesOf(null, { kept: "low", models: [] }).map(
        (choice) => choice.description,
      ),
    ).toEqual(["Default", null, null, null, null]);
    expect(
      effortChoicesOf(null, { kept: null, models: [] }).map(
        (choice) => choice.description,
      ),
    ).toEqual([null, null, null, null, null]);
  });

  it("offers nothing for a model with no levels", () => {
    expect(effortChoicesOf(HAIKU, { kept: "high", models: [] })).toEqual([]);
  });
});

describe("withEffort", () => {
  it("puts the effort picked for this launch in place of the default one", () => {
    expect(withEffort({ effort: "high", model: "opus" }, "max")).toEqual({
      effort: "max",
      model: "opus",
    });
  });

  it("keeps the default effort while none is picked, and nothing while the preferences have not arrived", () => {
    const kept = { effort: "high" as const };

    expect(withEffort(kept, null)).toBe(kept);
    expect(withEffort(undefined, "max")).toBeUndefined();
  });
});

describe("startChoiceOf", () => {
  it("has nothing to launch while the preferences have not arrived", () => {
    expect(startChoiceOf(undefined, LISTED)).toBeNull();
  });

  it("keeps the model and the permission mode as they are kept", () => {
    expect(
      startChoiceOf(
        {
          model: "opus[1m]",
          effort: "high",
          fastMode: false,
          permissionMode: "ask",
        },
        LISTED,
      ),
    ).toMatchObject({ model: "opus[1m]", permissionMode: "ask" });
  });

  it("sends the effort used and the fast mode the model supports", () => {
    expect(
      startChoiceOf(
        { model: "opus", effort: "max", fastMode: true, permissionMode: "own" },
        LISTED,
      ),
    ).toMatchObject({ effort: "high", fastMode: true, offered: true });
    expect(
      startChoiceOf(
        {
          model: "claude-sonnet-4-6",
          effort: "low",
          fastMode: true,
          permissionMode: "own",
        },
        LISTED,
      ),
    ).toMatchObject({ effort: "medium", fastMode: false, offered: true });
  });

  it("takes the fast mode of a model for its [1m] form", () => {
    expect(
      startChoiceOf(
        {
          model: "opus[1m]",
          effort: "high",
          fastMode: true,
          permissionMode: "own",
        },
        ALIASES,
      )?.fastMode,
    ).toBe(true);
  });

  it("never asks for fast mode when the preference is off", () => {
    expect(
      startChoiceOf(
        {
          model: "opus",
          effort: "high",
          fastMode: false,
          permissionMode: "own",
        },
        LISTED,
      )?.fastMode,
    ).toBe(false);
    expect(
      startChoiceOf(
        {
          model: "opus",
          effort: "high",
          fastMode: false,
          permissionMode: "own",
        },
        undefined,
      )?.fastMode,
    ).toBe(false);
  });

  it("leaves the effort to the host while the list has not arrived, and asks no fast mode since no toggle shows", () => {
    expect(
      startChoiceOf(
        { model: "opus", effort: "max", fastMode: true, permissionMode: "own" },
        undefined,
      ),
    ).toMatchObject({ effort: "max", fastMode: false, offered: true });
  });

  it("asks no fast mode for a kept model the list has no row for", () => {
    expect(
      startChoiceOf(
        {
          model: "claude-opus-4-1",
          effort: "high",
          fastMode: true,
          permissionMode: "own",
        },
        ALIASES,
      )?.fastMode,
    ).toBe(false);
  });

  it.each([
    { name: "an unknown model", value: "claude-opus-4-1" },
    { name: "a disabled model", value: "claude-haiku-4-5" },
  ])("refuses $name once Claude Code gave a list", ({ value }) => {
    expect(
      startChoiceOf(
        {
          model: value,
          effort: "high",
          fastMode: false,
          permissionMode: "own",
        },
        LISTED,
      )?.offered,
    ).toBe(false);
  });

  it("refuses nothing while Claude Code gave no list", () => {
    expect(
      startChoiceOf(
        {
          model: "claude-opus-4-1",
          effort: "high",
          fastMode: false,
          permissionMode: "own",
        },
        ALIASES,
      ),
    ).toMatchObject({ effort: "high", fastMode: false, offered: true });
  });
});

it("offers every effort and permission mode the host keeps, once each, in order", () => {
  const row = { ...OPUS, effortLevels: effortSchema.options.toReversed() };
  for (const [chosen, models] of [
    [row, []],
    [null, [HAIKU, row]],
  ] as const) {
    expect(
      effortChoicesOf(chosen, { kept: null, models }).map(({ value }) => value),
    ).toEqual(effortSchema.options);
  }
  expect(permissionChoicesOf(CLAUDE).map((choice) => choice.value)).toEqual(
    permissionModeSchema.options,
  );
});

it("names the five common efforts while no model says which it has", () => {
  expect(
    effortChoicesOf(null, { kept: null, models: [] }).map(
      ({ label, description }) => [label, description],
    ),
  ).toEqual([
    ["Low", null],
    ["Medium", null],
    ["High", null],
    ["Extra high", null],
    ["Max", null],
  ]);
});

it("names the five permission modes the way the mockup does", () => {
  expect(
    permissionChoicesOf(CLAUDE).map(({ label, description }) => [
      label,
      description,
    ]),
  ).toEqual([
    ["Default", "Your Claude Code settings"],
    ["Ask", "Asks before edits and commands"],
    ["Accept edits", "Edits without asking, asks for commands"],
    ["Auto", "Asks only for risky actions"],
    ["Full access", "Never asks"],
  ]);
});

it.each([
  [CLAUDE, "Fast mode, billed in usage credits"],
  [CODEX, "Fast mode, uses more of your allowance"],
  [{ ...CODEX, fastModeCost: null }, "Fast mode"],
  [null, "Fast mode"],
])("names the fast mode with what it costs with the agent", (agent, name) => {
  expect(fastModeOf(agent).name).toBe(name);
});
