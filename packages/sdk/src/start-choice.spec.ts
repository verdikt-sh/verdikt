import { describe, expect, it } from "vitest";

import { effortSchema } from "./preference.contract.js";
import {
  choiceSettingOf,
  EFFORTS,
  effortUsedOf,
  keptChoiceOf,
  startChoiceFrom,
  type StartModel,
  type StartModels,
  type StartPreferences,
} from "./start-choice.js";

const SONNET: StartModel = {
  value: "claude-sonnet-4-6",
  resolvedModel: null,
  effortLevels: ["medium", "high"],
  supportsFastMode: false,
  disabled: false,
};
const OPUS: StartModel = {
  ...SONNET,
  value: "opus",
  resolvedModel: "claude-opus-5-5",
  supportsFastMode: true,
};
const HAIKU: StartModel = { ...SONNET, value: "haiku", effortLevels: [] };
const LISTED: StartModels = {
  models: [OPUS, SONNET, HAIKU],
  complete: true,
};
const KEPT: StartPreferences = {
  model: "opus",
  effort: "max",
  permissionMode: "ask",
  fastMode: true,
};

it("orders every effort the preferences keep", () => {
  expect(EFFORTS).toEqual(effortSchema.options);
});

describe("effortUsedOf", () => {
  it.each([
    { effort: "high", used: "high" },
    { effort: "max", used: "high" },
    { effort: "low", used: "medium" },
  ] as const)(
    "uses $used for a kept $effort on a model with Medium and High",
    ({ effort, used }) => {
      expect(effortUsedOf(effort, SONNET)).toBe(used);
    },
  );

  it("keeps the preference for a model with no levels, or no row", () => {
    expect(effortUsedOf("max", HAIKU)).toBe("max");
    expect(effortUsedOf("xhigh", null)).toBe("xhigh");
  });
});

describe("startChoiceFrom", () => {
  it.each(["opus", "opus[1m]", "claude-opus-5-5"])(
    "keeps %s and the permission mode, with the effort and the fast mode its row takes",
    (model) => {
      expect(startChoiceFrom({ ...KEPT, model }, LISTED)).toEqual({
        model,
        effort: "high",
        permissionMode: "ask",
        fastMode: true,
        offered: true,
      });
    },
  );

  it("drops the fast mode of a model that has none", () => {
    expect(
      startChoiceFrom({ ...KEPT, model: SONNET.value }, LISTED).fastMode,
    ).toBe(false);
  });

  it("tells a model Claude Code does not list, and refuses none before it gave a list", () => {
    const kept = { ...KEPT, model: "claude-opus-4-1" };

    expect(startChoiceFrom(kept, LISTED).offered).toBe(false);
    expect(startChoiceFrom(kept, { ...LISTED, complete: false }).offered).toBe(
      true,
    );
    expect(startChoiceFrom(kept, null)).toEqual({
      ...kept,
      fastMode: false,
      offered: true,
    });
  });
});

const CLAUDE = { id: "claude", startsByDefault: true };

const OTHER = { id: "codex", startsByDefault: false };

const PREFERENCES = {
  model: "sonnet",
  effort: "medium",
  permissionMode: "own",
  fastMode: false,
  agentChoices: {},
} as const;

const CODEX = {
  model: "gpt-5",
  effort: null,
  permissionMode: "ask",
  fastMode: false,
} as const;

describe("keptChoiceOf", () => {
  it("reads the choices of Claude Code in the plain preferences", () => {
    expect(keptChoiceOf(PREFERENCES, CLAUDE)).toMatchObject({
      model: PREFERENCES.model,
      effort: PREFERENCES.effort,
    });
  });

  it("starts another agent on its own defaults, never on the model or the effort of Claude Code", () => {
    expect(
      keptChoiceOf({ ...PREFERENCES, model: "opus", effort: "low" }, OTHER),
    ).toEqual({
      model: "default",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  });
});

describe("choiceSettingOf", () => {
  it("saves a choice of Claude Code in its plain preference", () => {
    const change = { name: "model", value: "opus" } as const;

    expect(choiceSettingOf(PREFERENCES, { agent: CLAUDE, change })).toEqual(
      change,
    );
  });

  it("changes one choice of an agent and keeps the others", () => {
    expect(
      choiceSettingOf(
        { ...PREFERENCES, agentChoices: { codex: CODEX } },
        { agent: OTHER, change: { name: "effort", value: "max" } },
      ),
    ).toEqual({
      name: "agentChoices",
      value: { codex: { ...CODEX, effort: "max" } },
    });
  });
});
